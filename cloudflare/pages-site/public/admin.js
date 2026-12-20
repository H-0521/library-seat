const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g,
  c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

function todayLocal() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
$('#pickDate').value = todayLocal();

function hhmm(t) {
  return t ? String(t).slice(0, 5) : '';
}

async function adminLogin() {
  try {
    await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        role: 'admin',
        id: $('#adminId').value.trim(),
        password: $('#adminPwd').value
      })
    });
    $('#loginMsg').textContent = '';
    await loadAll();
  } catch (e) {
    $('#loginMsg').textContent = e.message;
  }
}

async function loadAll() {
  try {
    const d = await api('/api/admin/overview');
    const me = d.me || {};
    $('#userBar').textContent = me.username || '';
    if ($('#adminEmailInfo')) $('#adminEmailInfo').textContent = me.email || '未绑定';
    $('#view-admin-login').classList.add('hidden');
    $('#view-admin').classList.remove('hidden');
    renderSeats(d.seats || []);
    renderReservations(d.reservations || []);
    renderViolations(d.violations || []);
  } catch (e) {
    if (e.status === 401 || e.status === 403) {
      $('#loginMsg').textContent = e.status === 403 ? '当前账号不是管理员' : '';
      $('#view-admin-login').classList.remove('hidden');
      $('#view-admin').classList.add('hidden');
      return;
    }
    alert('加载后台数据失败：' + e.message);
  }
}

function renderSeats(seats) {
  $('#seatBody').innerHTML = seats.map(s => `
    <tr>
      <td>${esc(s.seat_id)}</td><td>${esc(s.floor)}</td><td>${esc(s.area)}</td><td>${esc(s.seat_number)}</td>
      <td>${s.seat_status === 'ACTIVE' ? '启用' : '停用'}</td>
      <td><button onclick="toggleSeat(${Number(s.seat_id)}, '${s.seat_status === 'ACTIVE' ? 'ACTIVE' : 'DISABLED'}')">
        ${s.seat_status === 'ACTIVE' ? '停用' : '启用'}</button></td>
    </tr>`).join('');
}

async function loadSeats() {
  const { seats } = await api('/api/admin/seats');
  renderSeats(seats);
}

async function addSeat() {
  try {
    await api('/api/admin/seats', {
      method: 'POST',
      body: JSON.stringify({
        floor: $('#newFloor').value.trim(),
        area: $('#newArea').value.trim(),
        seatNumber: $('#newNumber').value.trim()
      })
    });
    await loadSeats();
  } catch (e) { alert(e.message); }
}

async function toggleSeat(id, current) {
  try {
    await api(`/api/admin/seats/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: current === 'ACTIVE' ? 'DISABLED' : 'ACTIVE' })
    });
    await loadSeats();
  } catch (e) { alert(e.message); }
}

async function loadPickSeats() {
  try {
    const q = new URLSearchParams({
      date: $('#pickDate').value, start: $('#pickStart').value, end: $('#pickEnd').value
    });
    const { seats } = await api('/api/seats/available?' + q);
    $('#pickSeatBody').innerHTML = seats.length
      ? seats.map(s => `
        <tr><td>${esc(s.seat_id)}</td><td>${esc(s.floor)}</td><td>${esc(s.area)}</td><td>${esc(s.seat_number)}</td>
        <td><button onclick="adminReserve(${Number(s.seat_id)})">替 TA 预约</button></td></tr>`).join('')
      : '<tr><td colspan="5">该时段无空闲座位</td></tr>';
  } catch (e) { alert(e.message); }
}

async function adminReserve(seatId) {
  const studentId = $('#pickStudentId').value.trim();
  if (!studentId) return alert('请填写学生学号');
  try {
    await api('/api/seats', {
      method: 'POST',
      body: JSON.stringify({
        studentId, seatId,
        date: $('#pickDate').value,
        start: $('#pickStart').value,
        end: $('#pickEnd').value
      })
    });
    alert('替订成功');
    await Promise.all([loadReservations(), loadPickSeats()]);
  } catch (e) { alert(e.message); }
}

async function resetStudentPassword() {
  const studentId = $('#resetStudentId').value.trim();
  const newPassword = $('#resetNewPwd').value;
  const confirmPassword = $('#resetNewPwd2').value;
  const msg = $('#resetPwdMsg');
  msg.textContent = '';
  if (!studentId) { msg.textContent = '请输入学生学号'; return; }
  if (newPassword.length < 6 || newPassword.length > 32) {
    msg.textContent = '新密码长度需为 6-32 位'; return;
  }
  if (newPassword !== confirmPassword) {
    msg.textContent = '两次输入的新密码不一致'; return;
  }
  if (!confirm('确认重置学生 ' + studentId + ' 的密码？')) return;
  try {
    await api('/api/admin/reset-password', {
      method: 'POST',
      body: JSON.stringify({ studentId, newPassword })
    });
    $('#resetStudentId').value = '';
    $('#resetNewPwd').value = '';
    $('#resetNewPwd2').value = '';
    alert('学生密码已重置，旧登录已失效');
  } catch (e) {
    msg.textContent = e.message;
  }
}

async function updateAdminEmail() {
  const email = $('#adminBindEmail').value.trim();
  const currentPassword = $('#adminBindPwd').value;
  const msg = $('#adminEmailMsg');
  msg.textContent = '';
  if (!email) { msg.textContent = '请输入邮箱'; return; }
  if (!currentPassword) { msg.textContent = '请输入当前密码'; return; }
  try {
    const r = await api('/api/auth/email', {
      method: 'POST',
      body: JSON.stringify({ email, currentPassword })
    });
    $('#adminEmailInfo').textContent = r.email;
    $('#adminBindEmail').value = '';
    $('#adminBindPwd').value = '';
    alert('管理员邮箱已保存');
  } catch (e) {
    msg.textContent = e.message;
  }
}

async function changeAdminPassword() {
  const currentPassword = $('#adminCurPwd').value;
  const newPassword = $('#adminNewPwd').value;
  const confirmPassword = $('#adminNewPwd2').value;
  const msg = $('#adminPwdMsg');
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
    $('#adminCurPwd').value = '';
    $('#adminNewPwd').value = '';
    $('#adminNewPwd2').value = '';
    alert('管理员密码修改成功，其他设备上的登录已失效');
  } catch (e) {
    msg.textContent = e.message;
  }
}

function renderReservations(reservations) {
  $('#resBody').innerHTML = reservations.map(r => `
    <tr><td>${Number(r.reservation_id)}</td><td>${esc(r.student_name)}</td>
    <td>${esc(r.reserve_date)}</td><td>${esc(hhmm(r.start_time))} - ${esc(hhmm(r.end_time))}</td>
    <td>${esc(r.floor)}-${esc(r.area)}-${esc(r.seat_number)}</td>
    <td>${esc(r.reservation_status)}</td><td>${esc(r.check_in_time || '')}</td></tr>`).join('');
}

async function loadReservations() {
  const { reservations } = await api('/api/admin/reservations');
  renderReservations(reservations);
}

async function runViolations() {
  if (!confirm('立即扫描所有超时未签到的预约？')) return;
  try {
    const d = await api('/api/admin/run-violations', { method: 'POST' });
    alert('已处理 ' + (d.count || 0) + ' 条违约记录');
    await Promise.all([loadViolations(), loadReservations()]);
  } catch (e) { alert(e.message); }
}

function renderViolations(violations) {
  $('#vioBody').innerHTML = violations.map(v => `
    <tr><td>${Number(v.violation_id)}</td><td>${esc(v.student_name)}</td>
    <td>${Number(v.reservation_id)}</td><td>${esc(v.violation_reason)}</td>
    <td>${esc(v.violation_time)}</td></tr>`).join('');
}

async function loadViolations() {
  const { violations } = await api('/api/admin/violations');
  renderViolations(violations);
}

loadAll();
