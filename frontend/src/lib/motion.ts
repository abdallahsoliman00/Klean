/** The long, soft slow-down for anything that travels; the same curve as --glide in styles/tokens.css. */
export const GLIDE = 'cubic-bezier(.32,.72,0,1)';

/** False when the operating system asks for reduced motion. CSS honours that on its own (styles/base.css);
    animations started from script check this first. */
export const motionOk = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
