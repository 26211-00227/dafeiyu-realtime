// Local HTML can be opened with storage disabled (for example, in a
// restricted viewer). Keep the avatar and voice usable for this session.
const fallback = new Map();
let temporary = false;
function fail() {
  temporary = true;
  const note = document.getElementById('storageNote');
  if (note) note.hidden = false;
}
export const storage = {
  getItem(key) {
    if (!temporary)
      try {
        return window.localStorage.getItem(key);
      } catch {
        fail();
      }
    return fallback.get(key) ?? null;
  },
  setItem(key, value) {
    if (!temporary)
      try {
        window.localStorage.setItem(key, value);
        return;
      } catch {
        fail();
      }
    fallback.set(key, String(value));
  },
  removeItem(key) {
    if (!temporary)
      try {
        window.localStorage.removeItem(key);
        return;
      } catch {
        fail();
      }
    fallback.delete(key);
  },
};
