/**
 * Economiseur de donnees (v0.5.2) : pendant que le robot travaille, le navigateur ne charge NI les images d'Instagram NI les videos.
 * On coupe seulement les serveurs de contenu (scontent*, video*.cdninstagram.com / fbcdn.net) et les fichiers video : jamais les pages, scripts, styles, polices, API.
 * Les pages de connexion / defi (« accounts/login », « challenge ») gardent leurs images (code de verification, captcha).
 */
'use strict';

const VIDEO_EXT = ['mp4', 'webm', 'm4s', 'm3u8', 'mpd', 'mov', 'm4v', 'mkv', '3gp', 'flv'];
const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic', 'bmp'];

function parse(url) {
  const u = String(url || '').trim().toLowerCase();
  const m = /^https?:\/\/([^\/?#:@]*@)?([^\/?#:]+)(?::\d+)?([^?#]*)/.exec(u);
  if (!m) return null;
  const path = m[3] || '';
  const last = path.slice(path.lastIndexOf('/') + 1);
  const d = last.lastIndexOf('.');
  return { host: m[2], path, ext: d < 0 ? '' : last.slice(d + 1) };
}

const isCdn = h => h === 'cdninstagram.com' || h.endsWith('.cdninstagram.com') || h === 'fbcdn.net' || h.endsWith('.fbcdn.net');
const isContentHost = h => isCdn(h) && /^(scontent|video|instagram)[^.]*\./.test(h);          // scontent-cdg4-1.cdninstagram.com, video.xx.fbcdn.net, instagram.fcdg1-1.fna.fbcdn.net...

const isTtImgHost = h => /(^|\.)(tiktokcdn(-us|-eu)?\.com|ibyteimg\.com|byteimg\.com)$/.test(h) && !/^(lf|sf)\d/.test(h);   // photos / couvertures / avatars TikTok (pas lf16-…, qui sert l'interface)
/** Page VIDEO de TikTok (/@pseudo/video/ID) : la video n'est PAS coupee (le lecteur afficherait une erreur) ; seules les photos le sont. */
const isTtVideoPage = pg => /^https?:\/\/([^\/]+\.)?tiktok\.com\/[^?#]*\/(video|photo)\/\d/i.test(String(pg || ''));

/** Faut-il couper cette requete ? type = resourceType d'Electron / Chromium (« image », « media »...) ou ''. page = adresse de la page qui la demande. */
function shouldBlock(url, type, onInstagram, page) {
  const p = parse(url);
  if (!p) return false;                                                           // data:, blob:, chrome-extension:... : jamais
  if (VIDEO_EXT.indexOf(p.ext) >= 0 || String(type || '').toLowerCase() === 'media') return !isTtVideoPage(page);       // videos : partout (PR.SOCIAL, TurboAbonnes, Instagram, profils TikTok) ; sur une page video TikTok : gardee
  if (isTtImgHost(p.host) && /tiktok\.com/i.test(String(page || ''))) return IMAGE_EXT.indexOf(p.ext) >= 0 || String(type || '').toLowerCase() === 'image';   // photos TikTok
  if (!onInstagram) return false;
  if (/\/(accounts\/(login|emailsignup|password)|challenge|checkpoint)\b/.test(String(page || '').toLowerCase())) return false;   // connexion / verification : on garde les images
  if (!isCdn(p.host)) return false;
  if (p.path.indexOf('/o1/v/') >= 0 || p.path.indexOf('/v/t16') >= 0 || p.path.indexOf('/v/t2/') >= 0) return true;      // chemins video d'Instagram
  if (isContentHost(p.host)) return IMAGE_EXT.indexOf(p.ext) >= 0 || String(type || '').toLowerCase() === 'image';
  return false;                                                                   // static.cdninstagram.com (interface) : garde
}

/** Motifs pour Network.setBlockedURLs (mode Chrome / Edge / Brave) : ig = onglet Instagram, sinon onglet du site de taches (videos seulement). */
function blockedPatterns(onInstagram) {
  const out = VIDEO_EXT.filter(e => e !== '3gp' && e !== 'flv').map(e => '*.' + e + '*');
  if (onInstagram) out.push('*://scontent*.cdninstagram.com/*', '*://scontent*.fbcdn.net/*', '*://video*.cdninstagram.com/*', '*://video*.fbcdn.net/*', '*://instagram.*.fbcdn.net/*', '*://p*.tiktokcdn*.com/*', '*://*.ibyteimg.com/*');
  return out;
}

module.exports = { shouldBlock, blockedPatterns, VIDEO_EXT, IMAGE_EXT };
