const $ = s => document.querySelector(s);
const token = new URLSearchParams(location.search).get('token') || '';

async function resetPassword() {
  const newPassword = $('#resetPwd').value;
  const confirmPassword = $('#resetPwd2').value;
  const msg = $('#resetMsg');
  msg.textContent = '';
  if (!token) { msg.textContent = '重置链接无效'; return; }
  if (newPassword.length < 6 || newPassword.length > 32) {
    msg.textContent = '新密码长度需为 6-32 位'; return;
  }
  if (newPassword !== confirmPassword) {
    msg.textContent = '两次输入的新密码不一致'; return;
  }
  try {
    await api('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword })
    });
    $('#resetPwd').value = '';
    $('#resetPwd2').value = '';
    msg.textContent = '密码已重置，请返回登录页用新密码登录';
  } catch (e) {
    msg.textContent = e.message;
  }
}

if (!token) $('#resetMsg').textContent = '重置链接无效';
