const detail = document.querySelector('#detail');
const steps = document.querySelectorAll('[data-detail]');
for (const step of steps) {
  step.addEventListener('click', () => {
    for (const item of steps) item.setAttribute('aria-pressed', String(item === step));
    detail.textContent = step.dataset.detail;
  });
}
