() => {
  const correctOrigin = location.origin === 'https://zhyx.eingdong.com';
  const menu = [...document.querySelectorAll('.el-menu-item')].some(e => (e.textContent || '').trim() === '销售汇总');
  return {page_evaluation: true, origin: location.origin,
    logged_in: correctOrigin && location.hash !== '#/login' && menu};
}
