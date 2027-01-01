// Adapted from the native WebGPU passes in sky-system-meteor3d.js.
export async function createPass(device, resources, signal, baseUrl) {
  const manifestUrl = new URL('manifest.json', baseUrl)
  const request = async url => {
    const result = await fetch(url, { signal })
    if (!result.ok) throw new Error('天空资源加载失败 ' + result.status + ' ' + url.pathname)
    return result
  }
  const manifest = await (await request(manifestUrl)).json()
  if (manifest.version !== 1) throw new Error('不支持的天空资源版本')
  const response = name => request(new URL(manifest.textures[name], manifestUrl))
  const shader = await (await request(new URL(manifest.shader, manifestUrl))).text()
  function own(resource) {
    if (signal.aborted) {
      resource.destroy()
      signal.throwIfAborted()
    }
    resources.add(resource)
    return resource
  }
  async function loadStars(device) {
    const bytes = await (await response('stars.bin')).arrayBuffer()
    if (!bytes.byteLength || bytes.byteLength % 10) throw new Error('星表尺寸错误')
    const catalog = new DataView(bytes)
    const count = bytes.byteLength/10
    const data = new Float32Array(count*8)
    for (let i=0; i<count; i++) {
      const offset = i*10
      const magnitude = -2+10*catalog.getUint8(offset+6)/255
      const brightness = Math.max(0,Math.pow(10,-magnitude/2.5)-0.000631)*0.88
      data.set([catalog.getInt16(offset,true)/32767,catalog.getInt16(offset+2,true)/32767,
        catalog.getInt16(offset+4,true)/32767,brightness,catalog.getUint8(offset+7)/255,
        catalog.getUint8(offset+8)/255,catalog.getUint8(offset+9)/255,0],i*8)
    }
    const buffer = own(device.createBuffer({
      size:data.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST
    }))
    device.queue.writeBuffer(buffer,0,data)
    return {buffer,count}
  }

  async function loadCloudTextures(device) {
    const volume = async (name, edge) => {
      const bytes = await (await response(name)).arrayBuffer()
      if (bytes.byteLength !== edge ** 3) throw new Error('云纹理尺寸错误 ' + name)
      const size = [edge, edge, edge]
      const texture = own(device.createTexture({
        size, dimension: '3d', format: 'r8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
      }))
      device.queue.writeTexture({ texture }, bytes, { bytesPerRow: edge, rowsPerImage: edge }, size)
      return texture
    }
    const imageTexture = async name => {
      const image = await createImageBitmap(await (await response(name)).blob(),
        { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
      try {
        const size = [image.width, image.height]
        const texture = own(device.createTexture({
          size, format: 'rgba8unorm',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
        }))
        device.queue.copyExternalImageToTexture({ source: image, flipY: true }, { texture }, size)
        return texture
      } finally {
        image.close()
      }
    }
    const lookup = async (name, width, height, depth) => {
      const bytes = await (await response(name)).arrayBuffer()
      if (bytes.byteLength !== width*height*(depth ?? 1)*8) {
        throw new Error('大气查找表尺寸错误 ' + name)
      }
      const size = [width,height,depth ?? 1]
      const texture = own(device.createTexture({
        size, dimension: depth ? '3d' : '2d', format: 'rgba16float',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
      }))
      device.queue.writeTexture({texture},bytes,{bytesPerRow:width*8,rowsPerImage:height},size)
      return texture
    }
    return Promise.all([
      imageTexture('local_weather.png'),volume('shape.bin',128),volume('shape_detail.bin',32),
      lookup('transmittance.bin',256,64),lookup('irradiance.bin',64,16),
      lookup('scattering.bin',256,128,32),imageTexture('turbulence.png')
    ])
  }
  const hdrFormat = 'rgba16float'
  const module = device.createShaderModule({ code: shader })
  const { messages } = await module.getCompilationInfo()
  const errors = messages.filter(message => message.type === 'error')
  if (errors.length) throw new Error(errors.map(error => error.message).join('\n'))
  const pipeline = await device.createRenderPipelineAsync({
    layout: 'auto', vertex: { module, entryPoint: 'vertex' },
    fragment: { module, entryPoint: 'fragment', targets: [{ format: hdrFormat }] }
  })
  const starPipeline = await device.createRenderPipelineAsync({
    layout:'auto',vertex:{module,entryPoint:'starVertex'},
    fragment:{module,entryPoint:'starFragment',targets:[{format:hdrFormat,blend:{
      color:{srcFactor:'one',dstFactor:'one',operation:'add'},
      alpha:{srcFactor:'zero',dstFactor:'one',operation:'add'}
    }}]}
  })
  const params = new Float32Array(13 * 4)
  const buffer = own(device.createBuffer({ size: params.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }))
  const [textures, starCatalog] = await Promise.all([loadCloudTextures(device), loadStars(device)])
  const sampler = device.createSampler({
    addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat',
    minFilter: 'linear', magFilter: 'linear'
  })
  const sourceBindings = [
    { binding: 0, resource: { buffer } },
    { binding: 1, resource: sampler },
    { binding: 6, resource: device.createSampler({minFilter:'linear',magFilter:'linear'}) },
    ...textures.map((texture,index) => ({binding:[2,3,4,7,8,9,12][index],resource:texture.createView()}))
  ]
  const starBindings = device.createBindGroup({
    layout:starPipeline.getBindGroupLayout(0),
    entries:[{binding:0,resource:{buffer}},{binding:10,resource:{buffer:starCatalog.buffer}}]
  })
  let starTarget, starView, bindings
  return function draw(output, width, height, values) {
    if (!starTarget || starTarget.width !== width || starTarget.height !== height) {
      if (starTarget) {
        resources.delete(starTarget)
        starTarget.destroy()
      }
      starTarget = own(device.createTexture({
        size:[width,height], format:hdrFormat,
        usage:GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
      }))
      starView = starTarget.createView()
      bindings = device.createBindGroup({
        layout:pipeline.getBindGroupLayout(0),
        entries:[...sourceBindings,{binding:11,resource:starView}]
      })
    }
    params.set(values)
    const sceneView = output.createView()
    device.queue.writeBuffer(buffer,0,params)
    const encoder = device.createCommandEncoder()
    if (params[13]<-0.09) {
      const starPass = encoder.beginRenderPass({colorAttachments:[{
        view:starView,loadOp:'clear',clearValue:[0,0,0,0],storeOp:'store'
      }]})
      starPass.setPipeline(starPipeline)
      starPass.setBindGroup(0,starBindings)
      starPass.draw(6,starCatalog.count)
      starPass.end()
    }
    const pass = encoder.beginRenderPass({ colorAttachments: [{
      view: sceneView, loadOp: 'clear', clearValue: [0, 0, 0, 1], storeOp: 'store'
    }] })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindings)
    pass.draw(3)
    pass.end()
    device.queue.submit([encoder.finish()])
  }
}
