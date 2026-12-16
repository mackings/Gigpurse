const form = document.querySelector('.stage');
const button = form.querySelector('button');
const label = { client: 'Sign up to hire', musician: 'Sign up to play' };
function sync() {
  const role = new FormData(form).get('role');
  button.disabled = !role;
  button.textContent = label[role] ?? 'Pick a side';
}
form.addEventListener('change', sync);
sync();
// Mockup only: the real page goes on to /signup?role=...
form.addEventListener('submit', (e) => {
  e.preventDefault();
  form.querySelector('.status').textContent = `Mockup: goes to /signup?role=${new FormData(form).get('role')}`;
});
