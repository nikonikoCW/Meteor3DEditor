// 每个高斯依次存储中心 xyz、线性缩放 xyz、单位四元数 xyzw 和 RGBA。
export const STRIDE = 14;
// 不含直流分量，每项按 RGB 三通道存储，最高三阶。
export const SH_TERMS = 15;
