// Hats carry the namespace, quota events always carry the real signed device.
// A self-knit receipt can never be used as a gift for a friend.
export const PERSONAL_SCOPE = 'personal';
export const personalDevice = (device: string) => 'personal:' + device;
export const billingDevice = (device: string) => device.replace(/^personal:/, '');
