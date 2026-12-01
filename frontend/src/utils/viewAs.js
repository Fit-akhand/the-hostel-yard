// Which account the maintenance admin is looking as. The server ignores it for everyone else.
const KEY = 'thy-view-as'

export const getViewAs = () => {
  try { return sessionStorage.getItem(KEY) || '' } catch { return '' }
}

export const setViewAs = (id) => {
  try {
    if (id) sessionStorage.setItem(KEY, id)
    else sessionStorage.removeItem(KEY)
  } catch { /* private windows may refuse storage */ }
}
