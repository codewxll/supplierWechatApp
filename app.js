App({
  onLaunch() {
    if (!wx.cloud) {
      console.error('基础库版本过低，无法使用云开发能力（需 2.2.3+）');
      return;
    }
    wx.cloud.init({
      // TODO: 替换为你的云开发环境 ID（开发者工具 → 云开发控制台 → 设置 → 环境 ID）
      env: 'cloud1-d7gy1jfx0da45bb88',
      traceUser: true
    });
  },
  globalData: {}
});
