let recorder = null;

const EMPTY_FORM = {
  name: '',
  contact: '',
  phone: '',
  business: '',
  capacity: '',
  machines: '',
  pros: '',
  remark: ''
};

function genRequestId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

Page({
  data: {
    statusBarHeight: 20,
    form: { ...EMPTY_FORM },
    quality: '',
    price: '',
    requestId: '',
    submitting: false,
    isAdmin: false,
    qualityOptions: ['优', '良', '中', '差'],
    priceOptions: ['高', '中', '低'],
    recording: false,
    activeField: '',
    activeLabel: '',
    bars: [0, 1, 2, 3, 4],
    progress: 0,
    total: 10,
    progressPct: 0
  },

  onLoad() {
    try {
      const info = wx.getWindowInfo();
      this.setData({ statusBarHeight: info.statusBarHeight || 20 });
    } catch (e) {}
    this.setData({ requestId: genRequestId() });
    this.initRecorder();
  },

  onShow() {
    this.flushPending();
    this.checkAdmin();
  },

  checkAdmin() {
    if (this._adminChecked || !wx.cloud) return;
    this._adminChecked = true;
    wx.cloud.callFunction({
      name: 'adminApi',
      data: { action: 'ping' },
      success: (res) => {
        if (res.result && res.result.code === 0) this.setData({ isAdmin: true });
      }
    });
  },

  goAdmin() {
    wx.navigateTo({ url: '/pages/admin/admin' });
  },

  /* ---------- 录音（原生 RecorderManager） ---------- */
  initRecorder() {
    recorder = wx.getRecorderManager();

    recorder.onStart(() => {
      this.setData({ recording: true });
    });

    recorder.onError(() => {
      this.setData({ recording: false, activeField: '' });
      wx.showToast({ title: '录音失败，请重试', icon: 'none' });
    });

    recorder.onStop((res) => {
      this.setData({ recording: false });
      if (res && res.tempFilePath) {
        this.recognize(res.tempFilePath);
      }
    });
  },

  askRecordAuth() {
    wx.showModal({
      title: '需要录音权限',
      content: '请在设置中开启麦克风权限后再使用语音录入',
      confirmText: '去设置',
      success: (r) => {
        if (r.confirm) wx.openSetting();
      }
    });
  },

  startVoice(e) {
    if (this.data.recording) {
      this.stopVoice();
      return;
    }
    if (!recorder) {
      wx.showToast({ title: '录音组件不可用', icon: 'none' });
      return;
    }
    const { field, label } = e.currentTarget.dataset;
    wx.getSetting({
      success: (res) => {
        if (res.authSetting['scope.record'] === false) {
          this.askRecordAuth();
          return;
        }
        wx.authorize({
          scope: 'scope.record',
          success: () => {
            this.voiceBase = this.data.form[field] || '';
            this.setData({ activeField: field, activeLabel: label });
            recorder.start({
              duration: 30000,        // 最长 30s，符合一句话识别限制
              sampleRate: 16000,      // 匹配腾讯云 16k_zh
              numberOfChannels: 1,
              encodeBitRate: 96000,
              format: 'PCM'           // 原始流，避免机型间编码差异
            });
          },
          fail: () => this.askRecordAuth()
        });
      }
    });
  },

  stopVoice() {
    if (recorder && this.data.recording) recorder.stop();
  },

  /* ---------- 云函数语音识别 ---------- */
  recognize(filePath) {
    console.log('录音文件:', filePath);
    wx.showLoading({ title: '识别中', mask: true });
    wx.getFileSystemManager().readFile({
      filePath,
      encoding: 'base64',
      success: (r) => {
        const m = /\.([a-zA-Z0-9]+)$/.exec(filePath);
        const format = m ? m[1].toLowerCase() : 'pcm';
        wx.cloud.callFunction({
          name: 'asr',
          data: { voiceBase64: r.data, format },
          success: (res) => {
            wx.hideLoading();
            const text = res.result && res.result.text;
            if (text) {
              this.applyVoice(text);
            } else {
              wx.showToast({ title: '没有识别到内容，请重试', icon: 'none' });
            }
          },
          fail: (err) => {
            wx.hideLoading();
            console.error('asr 云函数调用失败：', err);
            wx.showToast({ title: '识别服务异常，请重试', icon: 'none' });
          }
        });
      },
      fail: () => {
        wx.hideLoading();
        wx.showToast({ title: '录音读取失败', icon: 'none' });
      }
    });
  },

  applyVoice(text) {
    const field = this.data.activeField;
    if (!field || !text) return;
    const value = (this.voiceBase || '') + text;
    this.setData({ [`form.${field}`]: value });
    this.refreshProgress();
  },

  noop() {},

  /* ---------- 表单交互 ---------- */
  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: e.detail.value });
    this.refreshProgress();
  },

  onPick(e) {
    const { group, value } = e.currentTarget.dataset;
    this.setData({ [group]: this.data[group] === value ? '' : value });
    this.refreshProgress();
  },

  refreshProgress() {
    const f = this.data.form;
    let count = 0;
    Object.keys(f).forEach((k) => {
      if (String(f[k]).trim()) count += 1;
    });
    if (this.data.quality) count += 1;
    if (this.data.price) count += 1;
    const total = this.data.total;
    this.setData({
      progress: count,
      progressPct: Math.round((count / total) * 100)
    });
  },

  onReset() {
    this.setData({
      form: { ...EMPTY_FORM },
      quality: '',
      price: '',
      requestId: genRequestId(),
      progress: 0,
      progressPct: 0
    });
  },

  /* ---------- 上传信息：统一走 submitSupplier 云函数 ---------- */
  onSubmit() {
    const f = this.data.form;
    if (this.data.submitting) return;
    if (!f.name.trim()) {
      wx.showToast({ title: '请填写供应商名称', icon: 'none' });
      return;
    }
    if (f.phone.trim() && !/^1\d{10}$/.test(f.phone.trim())) {
      wx.showToast({ title: '联系方式格式有误', icon: 'none' });
      return;
    }

    const payload = {
      ...f,
      quality: this.data.quality,
      price: this.data.price,
      requestId: this.data.requestId
    };

    if (!wx.cloud) {
      this.saveToLocal(payload);
      return;
    }

    this.setData({ submitting: true });
    wx.showLoading({ title: '上传中', mask: true });
    wx.cloud.callFunction({
      name: 'submitSupplier',
      data: payload,
      success: (res) => {
        this.setData({ submitting: false });
        wx.hideLoading();
        const r = res.result || {};
        if (r.code === 0) {
          const duplicated = r.data && r.data.duplicated;
          wx.showModal({
            title: duplicated ? '此前已上传' : '上传成功',
            content: duplicated
              ? `「${f.name}」已存在云端，无需重复提交`
              : `「${f.name}」已上传至云端档案库`,
            confirmText: '继续添加',
            cancelText: '留在本页',
            success: (m) => {
              if (m.confirm) this.onReset();
            }
          });
        } else if (r.code === 1001) {
          wx.showToast({ title: r.message || '填写内容有误', icon: 'none' });
        } else {
          console.error('submitSupplier 服务端错误：', r);
          this.saveToLocal(payload);
        }
      },
      fail: (err) => {
        this.setData({ submitting: false });
        wx.hideLoading();
        console.error('submitSupplier 调用失败：', err);
        this.saveToLocal(payload);
      }
    });
  },

  saveToLocal(payload) {
    const list = wx.getStorageSync('supplier_records') || [];
    if (!list.some((item) => item.requestId === payload.requestId)) {
      list.unshift({ ...payload, savedAt: Date.now(), pendingSync: true });
      wx.setStorageSync('supplier_records', list);
    }
    wx.showModal({
      title: '已本地暂存',
      content: '上传失败，本条已暂存本机（不重复暂存），回到本页时会自动重试补传',
      showCancel: false,
      confirmText: '知道了'
    });
  },

  /* ---------- 暂存补传：回到本页自动重试 ---------- */
  flushPending() {
    if (!wx.cloud || this._flushing) return;
    const list = wx.getStorageSync('supplier_records') || [];
    if (!list.length) return;

    this._flushing = true;
    const remaining = [];
    let uploaded = 0;

    Promise.all(list.map((item) => {
      const { savedAt, pendingSync, ...payload } = item;
      return wx.cloud.callFunction({ name: 'submitSupplier', data: payload })
        .then((res) => {
          if (res.result && res.result.code === 0) {
            uploaded += 1;
          } else {
            remaining.push(item);
          }
        })
        .catch(() => {
          remaining.push(item);
        });
    })).then(() => {
      wx.setStorageSync('supplier_records', remaining);
      this._flushing = false;
      if (uploaded > 0) {
        wx.showToast({ title: `已补传 ${uploaded} 条暂存记录`, icon: 'none' });
      }
    });
  }
});
