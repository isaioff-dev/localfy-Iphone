// PWA: el plugin LocalFyMedia solo existe en Android; aquí todo queda desactivado.
const noop = () => {};
export const bgStatus = async () => ({ ignoring: true, brand: '' });
export const bgRequest = noop;
export const shareWhatsApp = async () => ({ ok: false });
export const keepAwake = noop;
export const shareImage = async () => ({ ok: false });
export const notifyMessage = noop;
export const clearMsgNotif = noop;
export const messageWatch = async () => {};
export const onOpenChat = noop;
export const initMedia = noop;
