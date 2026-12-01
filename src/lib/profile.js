export const emptyProfile = () => ({ name: '', about: '', area: '' });

export function profileFromForm(form) {
  const data = new FormData(form);
  return {
    name: String(data.get('name') || '').trim(),
    area: String(data.get('area') || '').trim(),
    about: String(data.get('about') || '').trim(),
  };
}