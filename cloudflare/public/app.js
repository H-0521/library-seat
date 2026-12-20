const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g,
  c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

function todayLocal() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
$('#date').value = todayLocal();

function hhmm(t) {
  return t ? String(t).slice(0, 5) : '';
}

function showRegister() {
  $('#view-login').classList.add('hidden');
  $('#view-forgot').classList.add('hidden');
  $('#view-register').classList.remove('hidden');
  $('#loginMsg').textContent = '';
  $('#registerMsg').textContent = '';
  $('#regId').focus();
}

function showLogin() {
  $('#view-register').classList.add('hidden');
  $('#view-forgot').classList.add('hidden');
  $('#view-login').classList.remove('hidden');
  $('#registerMsg').textContent = '';
  $('#forgotMsg').textContent = '';
  $('#loginId').focus();
}

function showForgot() {
  $('#view-login').classList.add('hidden');
  $('#view-register').classList.add('hidden');
  $('#view-forgot').classList.remove('hidden');
  $('#loginMsg').textContent = '';
  $('#forgotMsg').textContent = '';
  $('#forgotEmail').focus();
}

async function sendReset() {
  const email = $('#forgotEmail').value.trim();
  const msg = $('#forgotMsg');
  if (!email) { msg.textContent = '请输入邮箱'; return; }
  try {
    await api('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email })
    });
    msg.textContent = '如果该邮箱存在，重置邮件已发送，请检查收件箱和垃圾箱';
  } catch (e) {
    msg.textContent = e.message;
  }
}

async function login() {
  try {
    const loginResult = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        role: $('#role').value,
        id: $('#loginId').value.trim(),
        password: $('#loginPwd').value
      })
    });
    $('#loginMsg').textContent = '';
    if (loginResult.admin) {
      location.href = '/admin.html';
      return;
    }
    await loadMe();
  } catch (e) {
    $('#loginMsg').textContent = e.message;
  }
}

async function register() {
  const password = $('#regPwd').value;
  const confirm = $('#regPwd2').value;
  if (password !== confirm) {
    $('#registerMsg').textContent = '两次输入的密码不一致';
    return;
  }
  try {
    await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        studentId: $('#regId').value.trim(),
        name: $('#regName').value.trim(),
        phone: $('#regPhone').value.trim(),
        email: $('#regEmail').value.trim(),
        password
      })
    });
    $('#registerMsg').textContent = '';
    await loadMe();
  } catch (e) {
    $('#registerMsg').textContent = e.message;
  }
}

async function loadMe() {
  try {
    const me = await api('/api/auth/me');
    if (me.admin) {
      location.href = '/admin.html';
      return;
    }
    $('#userBar').textContent = me.username;
    if ($('#emailInfo')) $('#emailInfo').textContent = me.email || '未绑定';
    $('#logoutBtn').classList.remove('hidden');
    if (me.admin) $('#adminLink').classList.remove('hidden');
    $('#view-login').classList.add('hidden');
    $('#view-register').classList.add('hidden');
    $('#view-forgot').classList.add('hidden');
    $('#view-main').classList.remove('hidden');
    await loadMine();
  } catch (e) {
    $('#view-login').classList.remove('hidden');
    $('#view-register').classList.add('hidden');
    $('#view-forgot').classList.add('hidden');
    $('#view-main').classList.add('hidden');
    $('#logoutBtn').classList.add('hidden');
    $('#adminLink').classList.add('hidden');
  }
}

async function searchSeats() {
  try {
    const q = new URLSearchParams({
      date: $('#date').value, start: $('#start').value, end: $('#end').value
    });
    const { seats } = await api('/api/seats/available?' + q);
    $('#seatBody').innerHTML = seats.length
      ? seats.map(s => `
        <tr><td>${esc(s.seat_id)}</td><td>${esc(s.floor)}</td><td>${esc(s.area)}</td><td>${esc(s.seat_number)}</td>
        <td><button onclick="reserve(${Number(s.seat_id)})">预约</button></td></tr>`).join('')
      : '<tr><td colspan="5">该时段暂无空闲座位，请更换时段或区域</td></tr>';
  } catch (e) { alert(e.message); }
}

async function reserve(seatId) {
  try {
    await api('/api/seats', {
      method: 'POST',
      body: JSON.stringify({
        seatId,
        date: $('#date').value,
        start: $('#start').value,
        end: $('#end').value
      })
    });
    alert('预约成功');
    await Promise.all([loadMine(), searchSeats()]);
  } catch (e) { alert(e.message); }
}

function statusText(s) {
  return ({
    PENDING: '待签到', IN_USE: '使用中', COMPLETED: '已完成',
    CANCELED: '已取消', VIOLATED: '已违约'
  })[s] || s;
}

function reservationTimes(r) {
  const start = Date.parse(`${r.reserve_date}T${hhmm(r.start_time)}:00+08:00`);
  const end = Date.parse(`${r.reserve_date}T${hhmm(r.end_time)}:00+08:00`);
  return { start, end };
}

function reservationActions(r) {
  if (r.reservation_status === 'PENDING') {
    const { start, end } = reservationTimes(r);
    const now = Date.now();
    const checkin = now >= start - 15 * 60 * 1000 && now <= end
      ? `<button onclick="checkin(${Number(r.reservation_id)})">签到</button>` : '';
    const cancel = now < start + 15 * 60 * 1000
      ? `<button class="danger" onclick="cancelRes(${Number(r.reservation_id)})">取消</button>` : '';
    return checkin + cancel;
  }
  if (r.reservation_status === 'IN_USE') {
    return `<button onclick="finishRes(${Number(r.reservation_id)})">结束使用</button>`;
  }
  return '';
}

async function loadMine() {
  const d = await api('/api/seats/mine');
  const list = d.reservations || [];
  $('#mineBody').innerHTML = list.length
    ? list.map(r => `
      <tr>
        <td>${esc(r.reserve_date)}</td>
        <td>${esc(hhmm(r.start_time))} - ${esc(hhmm(r.end_time))}</td>
        <td>${esc(r.floor)}-${esc(r.area)}-${esc(r.seat_number)}</td>
        <td>${esc(statusText(r.reservation_status))}</td>
        <td>${reservationActions(r)}</td>
      </tr>`).join('')
    : '<tr><td colspan="5">暂无预约记录</td></tr>';

  $('#credit').textContent = d.credit != null ? d.credit : '--';
  const vs = d.violations || [];
  $('#violationList').innerHTML = vs.length
    ? vs.map(v => `<li>${esc(v.violation_time)}：${esc(v.violation_reason)}（预约 #${Number(v.reservation_id)}）</li>`).join('')
    : '<li>暂无违约记录</li>';
}

async function updateEmail() {
  const email = $('#bindEmail').value.trim();
  const currentPassword = $('#bindPwd').value;
  const msg = $('#emailMsg');
  msg.textContent = '';
  if (!email) { msg.textContent = '请输入邮箱'; return; }
  if (!currentPassword) { msg.textContent = '请输入当前密码'; return; }
  try {
    const r = await api('/api/auth/email', {
      method: 'POST',
      body: JSON.stringify({ email, currentPassword })
    });
    $('#emailInfo').textContent = r.email;
    $('#bindEmail').value = '';
    $('#bindPwd').value = '';
    alert('邮箱已保存');
  } catch (e) {
    msg.textContent = e.message;
  }
}

async function changePassword() {
  const currentPassword = $('#curPwd').value;
  const newPassword = $('#newPwd').value;
  const confirmPassword = $('#newPwd2').value;
  const msg = $('#pwdMsg');
  msg.textContent = '';
  if (!currentPassword) { msg.textContent = '请输入当前密码'; return; }
  if (newPassword.length < 6 || newPassword.length > 32) {
    msg.textContent = '新密码长度需为 6-32 位'; return;
  }
  if (newPassword !== confirmPassword) {
    msg.textContent = '两次输入的新密码不一致'; return;
  }
  if (newPassword === currentPassword) {
    msg.textContent = '新密码不能与当前密码相同'; return;
  }
  try {
    await api('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword })
    });
    $('#curPwd').value = '';
    $('#newPwd').value = '';
    $('#newPwd2').value = '';
    alert('密码修改成功，其他设备上的登录已失效');
  } catch (e) {
    msg.textContent = e.message;
  }
}

async function checkin(id) {
  try { await api(`/api/seats/${id}/checkin`, { method: 'POST' }); await loadMine(); }
  catch (e) { alert(e.message); }
}

async function cancelRes(id) {
  if (!confirm('确认取消该预约？')) return;
  try { await api(`/api/seats/${id}/cancel`, { method: 'POST' }); await loadMine(); }
  catch (e) { alert(e.message); }
}

async function finishRes(id) {
  if (!confirm('确认结束使用并释放该座位？')) return;
  try { await api(`/api/seats/${id}/cancel`, { method: 'POST' }); await loadMine(); }
  catch (e) { alert(e.message); }
}

(async () => {
  await loadMe();
  if (location.hash === '#forgot') showForgot();
})();
