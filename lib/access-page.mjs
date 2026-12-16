// Render each portal's navigation on the server, including when JavaScript is disabled.
export function renderAccessPage(template, role) {
  const learner = role === 'learner';
  const fields = {
    brandHref: learner ? '/learn/' : '/',
    brandLabel: learner ? 'CỔNG HỌC VIÊN' : 'QUẢN TRỊ ĐÀO TẠO',
    visualTitle: learner ? 'Học lập trình web' : 'Quản lý học viên<br>và tiến độ',
    visualCopy: learner
      ? 'Năm giáo trình lập trình web, với bài thực hành và kiểm tra theo từng trình độ.'
      : 'Theo dõi hành trình học lập trình web từ bài học đầu tiên đến các bài kiểm tra cuối trình độ.',
    accessSwitch: learner ? '' : '<a href="/learn/" class="access-switch" id="access-switch">Đến trang học <i class="ph ph-arrow-up-right" aria-hidden="true"></i></a>',
    accessIcon: learner ? 'graduation-cap' : 'shield-check',
    accessTitle: learner ? 'Đăng nhập học viên' : 'Đăng nhập quản trị',
    accessCopy: learner ? 'Tiếp tục học với tiến độ đã lưu trong tài khoản của bạn.' : 'Nhập tài khoản quản trị để xem và quản lý tiến độ học tập.',
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => fields[key]);
}
