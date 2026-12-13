export const SLUG_CHARS = '23456789abcdefghjkmnpqrstuvwxyz';
export const SLUG_LENGTH = 10;
// Preserve legacy seven-character invitations.
const shape = new RegExp(`^[${SLUG_CHARS}]{7}(?:[${SLUG_CHARS}]{3})?$`);
export const isSlug = (slug: string): boolean => shape.test(slug);
