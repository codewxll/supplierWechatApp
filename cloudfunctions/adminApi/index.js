const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const VALID_STATUS = ['pending', 'approved', 'rejected'];
const VALID_QUALITY = ['优', '良', '中', '差'];
const VALID_PRICE = ['高', '中', '低'];

function getAdmins() {
  return String(process.env.ADMIN_OPENIDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

// 网页管理端没有微信 OPENID，改用共享口令鉴权（云函数环境变量 ADMIN_TOKEN）
function isAuthorized(OPENID, admins, event) {
  if (admins.indexOf(OPENID) > -1) return true;
  const token = process.env.ADMIN_TOKEN;
  return Boolean(token) && String(event.adminToken || '') === token;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const admins = getAdmins();
  const action = event.action || 'list';

  if (!isAuthorized(OPENID, admins, event)) {
    return {
      code: 4030,
      message: admins.length === 0 && !process.env.ADMIN_TOKEN ? '尚未配置管理员白名单' : '当前账号无管理权限',
      data: { openid: OPENID, unconfigured: admins.length === 0 && !process.env.ADMIN_TOKEN }
    };
  }

  try {
    if (action === 'ping') {
      return { code: 0, message: 'ok', data: { isAdmin: true } };
    }

    if (action === 'list') {
      const page = Math.max(1, parseInt(event.page, 10) || 1);
      const pageSize = Math.min(1000, Math.max(1, parseInt(event.pageSize, 10) || 20));
      const keyword = String(event.keyword || '').trim().slice(0, 50);
      const contact = String(event.contact || '').trim().slice(0, 50);
      const status = VALID_STATUS.indexOf(event.status) > -1 ? event.status : '';
      const quality = [].concat(event.quality || []).filter((q) => VALID_QUALITY.indexOf(q) > -1);
      const price = VALID_PRICE.indexOf(event.price) > -1 ? event.price : '';
      const dateFrom = /^\d{4}-\d{2}-\d{2}/.test(String(event.dateFrom || '')) ? String(event.dateFrom) : '';
      const dateTo = /^\d{4}-\d{2}-\d{2}/.test(String(event.dateTo || '')) ? String(event.dateTo) : '';

      const conditions = [];
      if (status) conditions.push({ status });
      if (quality.length) conditions.push({ quality: _.in(quality) });
      if (price) conditions.push({ price });
      if (dateFrom) conditions.push({ createdAt: _.gte(new Date(dateFrom)) });
      if (dateTo) conditions.push({ createdAt: _.lte(new Date(dateTo + ' 23:59:59.999')) });
      if (keyword) {
        const reg = db.RegExp({ regexp: escapeRegExp(keyword), options: 'i' });
        conditions.push(_.or([{ name: reg }, { business: reg }]));
      }
      if (contact) {
        conditions.push({ contact: db.RegExp({ regexp: escapeRegExp(contact), options: 'i' }) });
      }
      const where = conditions.length ? _.and(...conditions) : {};

      const coll = db.collection('suppliers');
      const [countRes, listRes] = await Promise.all([
        coll.where(where).count(),
        coll.where(where).orderBy('createdAt', 'desc').skip((page - 1) * pageSize).limit(pageSize).get()
      ]);

      return {
        code: 0,
        message: 'ok',
        data: {
          list: listRes.data,
          total: countRes.total,
          page,
          pageSize,
          hasMore: page * pageSize < countRes.total
        }
      };
    }

    if (action === 'detail') {
      const id = String(event.id || '');
      if (!id) return { code: 1001, message: '缺少记录 ID', data: null };
      try {
        const res = await db.collection('suppliers').doc(id).get();
        return { code: 0, message: 'ok', data: res.data };
      } catch (e) {
        return { code: 1004, message: '记录不存在或已被删除', data: null };
      }
    }

    if (action === 'updateStatus') {
      const id = String(event.id || '');
      const status = String(event.status || '');
      const reviewNote = String(event.reviewNote || '').trim().slice(0, 200);
      if (!id) return { code: 1001, message: '缺少记录 ID', data: null };
      if (VALID_STATUS.indexOf(status) === -1) return { code: 1001, message: '状态不合法', data: null };

      const res = await db.collection('suppliers').doc(id).update({
        data: {
          status,
          reviewNote,
          reviewedBy: OPENID || 'web-admin',
          updatedAt: db.serverDate()
        }
      });
      if (!res.stats.updated) return { code: 1004, message: '记录不存在或已被删除', data: null };
      return { code: 0, message: 'ok', data: { id, status } };
    }

    return { code: 1001, message: '未知操作', data: null };
  } catch (err) {
    console.error('adminApi error:', err);
    return { code: 1500, message: '服务器异常', data: null };
  }
};
