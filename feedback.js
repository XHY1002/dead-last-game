const pressedButtons = new Set();

function releaseButtons() {
  for (const button of pressedButtons) button.classList.remove('touch-pressed');
  pressedButtons.clear();
}

document.addEventListener('pointerdown', event => {
  const button = event.target.closest('button');
  if (!button || button.disabled || !event.isPrimary) return;
  releaseButtons();
  pressedButtons.add(button);
  button.classList.add('touch-pressed');
});

document.addEventListener('pointerup', releaseButtons);
document.addEventListener('pointercancel', releaseButtons);
window.addEventListener('blur', releaseButtons);
document.addEventListener('visibilitychange', releaseButtons);

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  const bounds = button.getBoundingClientRect();
  const ripple = document.createElement('span');
  ripple.className = 'tap-feedback';
  ripple.setAttribute('aria-hidden', 'true');
  ripple.style.left = `${bounds.left}px`;
  ripple.style.top = `${bounds.top}px`;
  ripple.style.width = `${bounds.width}px`;
  ripple.style.height = `${bounds.height}px`;
  document.body.appendChild(ripple);
  setTimeout(() => ripple.remove(), 420);
}, true);
