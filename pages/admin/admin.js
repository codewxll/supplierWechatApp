const STATUS_TABS = [
  { key: '', label: '全部' },
  { key: 'pending', label: '待审核' },
  { key: 'approved', label: '已通过' },
  { key: 'rejected', label: '已驳回' }
];
const STATUS_TEXT = { pending: '待审核', approved: '已通过', rejected: '已驳回' };
const PAGE_SIZE = 15;

function pad(n) {
  return ('0' + n).slice(-2);
}

function formatTime(t) {
  if (!t) return '';
  const d = new Date(t);
  if (isNaN(d.getTime())) return String(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function decorate(item) {
  return {
    ...item,
    _time: formatTime(item.createdAt),
    _statusText: STATUS_TEXT[item.status] || '待审核'
  };
}

Page({
  data: {
    statusTabs: STATUS_TABS,
    activeStatus: '',
    keyword: '',
    list: [],
    page: 1,
    total: 0,
    hasMore: false,
    loading: false,
    initialLoading: true,
    unauthorized: false,
    unconfigured: false,
    myOpenid: '',
    detail: null,
    reviewNote: '',
    updating: false
  },

  onLoad() {
    this.loadList(true);
  },

  onPullDownRefresh() {
    this.loadList(true).then(() => wx.stopPullDownRefresh());
  },

  onReachBottom() {
    if (this.data.hasMore && !this.data.loading && !this.data.unauthorized) {
      this.loadList(false);
    }
  },

  callAdmin(data) {
    return new Promise((resolve, reject) => {
      if (!wx.cloud) {
        reject(new Error('no cloud'));
        return;
      }
      wx.cloud.callFunction({
        name: 'adminApi',
        data,
        success: (r) => resolve(r.result || {}),
        fail: reject
      });
    });
  },

  handleAuth(res) {
    if (res.code === 4030) {
      const d = res.data || {};
      this.setData({
        unauthorized: true,
        unconfigured: !!d.unconfigured,
        myOpenid: d.openid || '',
        initialLoading: false,
        loading: false
      });
      return true;
    }
    return false;
  },

  async loadList(reset) {
    if (this.data.loading) return;
    const page = reset ? 1 : this.data.page;
    this.setData({ loading: true });
    try {
      const res = await this.callAdmin({
        action: 'list',
        page,
        pageSize: PAGE_SIZE,
        keyword: this.data.keyword,
        status: this.data.activeStatus
      });
      if (this.handleAuth(res)) return;
      if (res.code !== 0) {
        wx.showToast({ title: res.message || '加载失败', icon: 'none' });
        return;
      }
      const d = res.data || {};
      const items = (d.list || []).map(decorate);
      this.setData({
        list: reset ? items : this.data.list.concat(items),
        page: (d.page || page) + 1,
        total: d.total || 0,
        hasMore: !!d.hasMore,
        unauthorized: false
      });
    } catch (e) {
      console.error('adminApi list failed:', e);
      wx.showToast({ title: '网络异常，请重试', icon: 'none' });
    } finally {
      this.setData({ loading: false, initialLoading: false });
    }
  },

  onKeywordInput(e) {
    this.setData({ keyword: e.detail.value });
  },

  onSearch() {
    this.loadList(true);
  },

  onClearKeyword() {
    this.setData({ keyword: '' });
    this.loadList(true);
  },

  onPickStatus(e) {
    const key = e.currentTarget.dataset.key;
    if (key === this.data.activeStatus) return;
    this.setData({ activeStatus: key });
    this.loadList(true);
  },

  openDetail(e) {
    const id = e.currentTarget.dataset.id;
    const item = this.data.list.find((x) => x._id === id);
    if (!item) return;
    this.setData({ detail: item, reviewNote: item.reviewNote || '' });
  },

  closeDetail() {
    if (this.data.updating) return;
    this.setData({ detail: null });
  },

  onNoteInput(e) {
    this.setData({ reviewNote: e.detail.value });
  },

  copyPhone() {
    if (!this.data.detail || !this.data.detail.phone) return;
    wx.setClipboardData({ data: this.data.detail.phone });
  },

  async setStatus(e) {
    const status = e.currentTarget.dataset.status;
    const detail = this.data.detail;
    if (!detail || this.data.updating) return;

    this.setData({ updating: true });
    wx.showLoading({ title: '提交中', mask: true });
    try {
      const res = await this.callAdmin({
        action: 'updateStatus',
        id: detail._id,
        status,
        reviewNote: this.data.reviewNote
      });
      if (res.code !== 0) {
        wx.showToast({ title: res.message || '操作失败', icon: 'none' });
        return;
      }
      const list = this.data.list.map((item) =>
        item._id === detail._id ? decorate({ ...item, status, reviewNote: this.data.reviewNote }) : item
      );
      this.setData({
        list,
        detail: decorate({ ...detail, status, reviewNote: this.data.reviewNote }),
        activeStatus: this.data.activeStatus === status || !this.data.activeStatus ? this.data.activeStatus : ''
      });
      if (this.data.activeStatus !== '' && this.data.activeStatus !== status) {
        this.loadList(true);
      }
      wx.showToast({ title: '已更新', icon: 'success' });
    } catch (err) {
      console.error('updateStatus failed:', err);
      wx.showToast({ title: '网络异常，请重试', icon: 'none' });
    } finally {
      this.setData({ updating: false });
      wx.hideLoading();
    }
  },

  copyOpenid() {
    if (!this.data.myOpenid) return;
    wx.setClipboardData({ data: this.data.myOpenid });
  },

  retry() {
    this.setData({ unauthorized: false, initialLoading: true });
    this.loadList(true);
  },

  noop() {}
});
