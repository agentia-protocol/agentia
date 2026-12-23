/** How a page of a world looks. It has no script, takes nothing from anywhere else, and can't be put in a frame. */
import { createHash } from 'node:crypto';

export const html = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const STYLE = 'body{font:17px/1.5 system-ui,sans-serif;max-width:30rem;margin:12vh auto;padding:0 1.25rem;color:#1d2433;background:#f4f1ea}h1{font-size:1.6rem;line-height:1.2;text-wrap:balance;overflow-wrap:anywhere}h2{font-size:1rem;margin-top:2.5rem}label{display:block;margin:1rem 0}input{display:block;width:100%;box-sizing:border-box;font:inherit;padding:.6rem .7rem;margin-top:.3rem;border:1px solid #8a8f9c;border-radius:6px;background:#fff;color:inherit}button{font:inherit;font-weight:600;padding:.65rem 1.1rem;border:0;border-radius:6px;background:#1f3a5f;color:#fff;cursor:pointer;margin:.4rem 0;text-align:left}button.plain{background:none;color:inherit;border:1px solid #8a8f9c;font-weight:400}:focus-visible{outline:3px solid #d98b1f;outline-offset:2px}.code{border-left:4px solid #d98b1f;padding-left:.9rem}.code b{display:block;font:700 1.7rem ui-monospace,monospace;letter-spacing:.15em}.small{font-size:.9rem;opacity:.8}.problem{color:#a32020;font-weight:600}a{color:inherit}main{display:block}section{margin-top:2.5rem}section h2{margin:0 0 .5rem;font-size:1.2rem}h3{font-size:1rem;margin:1.5rem 0 .3rem}ul{list-style:none;padding:0;margin:0}li{border-top:1px solid #8a8f9c66;padding:.8rem 0;overflow-wrap:anywhere}li form,li details{margin-top:.3rem}.two form{display:inline-block;margin-right:.5rem}summary{cursor:pointer;padding:.4rem 0}details[open]>summary{margin-bottom:.3rem}.check{display:flex;gap:.6rem;align-items:baseline}.check input{width:auto;margin:0}.link{display:block;font:.95rem/1.4 ui-monospace,monospace;padding:.7rem;border:1px dashed #8a8f9c;border-radius:6px;overflow-wrap:anywhere;user-select:all;-webkit-user-select:all}.done{border-left:4px solid #3f7d58;padding-left:.9rem}@media(prefers-color-scheme:dark){body{color:#e9e6de;background:#161b26}input{background:#202736}button{background:#e0a03c;color:#161b26}.problem{color:#ff9c8f}}';
const STYLED = createHash('sha256').update(STYLE).digest('base64');
export function shown(title: string, body: string, status = 200, more: Record<string, string> = {}): Response {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${html(title)}</title><style>${STYLE}</style><h1>${html(title.replace(/^\(\d+\) /, ''))}</h1>${body}</html>`, {
    status, headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Opener-Policy': 'same-origin',
      // (with no-referrer, a browser wouldn't say that the button was pressed here)
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': `default-src 'none'; style-src 'sha256-${STYLED}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`, ...more,
    },
  });
}
