const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const QUALITY_VALUES = ['', '优', '良', '中', '差'];
const PRICE_VALUES = ['', '高', '中', '低'];

function fail(message) {
  return { code: 1001, message, data: null };
}

function ok(id, duplicated) {
  return { code: 0, message: 'ok', data: { id, duplicated } };
}

function clean(v, max = 100) {
  return String(v == null ? '' : v).trim().slice(0, max);
}

exports.main = async (event) => {
  const name = clean(event.name);
  const contact = clean(event.contact);
  const phone = clean(event.phone);
  const business = clean(event.business, 200);
  const capacity = clean(event.capacity, 50);
  const quality = clean(event.quality);
  const price = clean(event.price);
  const requestId = clean(event.requestId, 64);
  const machinesRaw = event.machines;
  const machines = machinesRaw === '' || machinesRaw == null ? '' : Number(machinesRaw);

  if (!name) return fail('供应商名称不能为空');
  if (String(event.name || '').trim().length > 100) return fail('供应商名称不能超过 100 字');
  if (phone && !/^1\d{10}$/.test(phone)) return fail('联系方式格式有误');
  if (QUALITY_VALUES.indexOf(quality) === -1) return fail('质量水平取值不合法');
  if (PRICE_VALUES.indexOf(price) === -1) return fail('价格水平取值不合法');
  if (machines !== '' && (!Number.isInteger(machines) || machines < 0)) return fail('设备数量必须为非负整数');
  if (String(event.pros || '').trim().length > 500) return fail('优劣势不能超过 500 字');
  if (String(event.remark || '').trim().length > 300) return fail('备注不能超过 300 字');
  if (!requestId) return fail('缺少 requestId');

  const { OPENID } = cloud.getWXContext();

  try {
    const existed = await db.collection('suppliers').where({ requestId }).limit(1).get();
    if (existed.data.length) return ok(existed.data[0]._id, true);

    const res = await db.collection('suppliers').add({
      data: {
        name,
        contact,
        phone,
        business,
        capacity,
        machines,
        quality,
        price,
        pros: clean(event.pros, 500),
        remark: clean(event.remark, 300),
        requestId,
        _openid: OPENID,
        status: 'pending',
        createdAt: db.serverDate(),
        updatedAt: db.serverDate()
      }
    });

    return ok(res._id, false);
  } catch (err) {
    const msg = err.errMsg || err.message || '';
    if (String(err.errCode) === '-502002' || /duplicate/i.test(msg)) {
      const dup = await db.collection('suppliers').where({ requestId }).limit(1).get();
      if (dup.data.length) return ok(dup.data[0]._id, true);
    }
    console.error('submitSupplier error:', err);
    return { code: 1500, message: '服务器异常，请稍后重试', data: null };
  }
};
