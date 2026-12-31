import { ease } from './cakeStage.js';

export function createDishFlight(track, stage) {
  const form = track.closest('form');
  const source = stage.querySelector('.sauce img');
  const flights = Array.from(form.querySelectorAll('.dish-flight'), image => ({
    image, target: form.querySelector('[data-dish="' + image.dataset.product + '"]'),
  }));
  return function paintFlight() {
    const remaining = track.getBoundingClientRect().bottom;
    const height = stage.offsetHeight;
    const progress = (height - remaining) / height;
    // Release fixed layers once the last item lands, even at a padded #menu anchor.
    const flying = progress > 0 && progress < .98;
    form.toggleAttribute('data-flying', flying);
    if (!flying) return;
    const origin = source.getBoundingClientRect();
    const startX = origin.left + origin.width / 2;
    const startY = origin.top + origin.height / 2 + height - remaining;
    const arc = Math.min(innerWidth * .19, 255);
    const destinations = flights.map(({ target }) => target.getBoundingClientRect());
    flights.forEach(({ image }, i) => {
      const dest = destinations[i];
      const sauce = image.dataset.product === 'xo';
      const t = ease((progress - i*.035) / (.74 + i*.085));
      const curve = Math.sin(Math.PI * t);
      const x = startX + (dest.left + dest.width/2 - startX)*t + [-.68,.64,1.12][i]*arc*curve;
      const y = startY + (dest.top + dest.height/2 - startY)*t + [-32,30,-15][i]*curve;
      const size = dest.width + (origin.width*(sauce ? 1 : .68) - dest.width) * (1-t)**2;
      image.style.opacity = sauce ? 1 : Math.min(1,t*8);
      image.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%) scale(${size/100}) rotate(${[-22,19,12][i]*curve}deg)`;
    });
  };
}
