const clamp = value => Math.min(1, Math.max(0, value));

export function createDishFlight(track, stage) {
  const form = track.closest('form');
  const source = stage.querySelector('.sauce .platter img');
  const flights = Array.from(form.querySelectorAll('.dish-flight'), image => ({
    image,
    target: form.querySelector('[data-dish="' + image.dataset.product + '"]'),
  }));

  return function paintFlight() {
    const height = stage.offsetHeight;
    const remaining = track.getBoundingClientRect().bottom;
    const progress = clamp((height - remaining) / (height + 40));
    const flying = progress > 0 && progress < 1;
    form.toggleAttribute('data-flying', flying);
    if (!flying) return;

    const origin = source.getBoundingClientRect();
    const startX = origin.left + origin.width / 2;
    const startY = height * .45;
    const arc = Math.min(innerWidth * .12, 240);
    const destinations = flights.map(({ target }) => target.getBoundingClientRect());
    flights.forEach(({ image }, index) => {
      const destination = destinations[index];
      const sauce = image.dataset.product === 'xo';
      const t = clamp(progress * 1.15 - (sauce ? .15 : 0));
      const ease = t * t * (3 - 2 * t);
      const curve = Math.sin(Math.PI * t);
      const x = startX + (destination.left + destination.width / 2 - startX) * ease + (sauce ? .45 : -.55) * arc * curve;
      const y = startY + (destination.top + destination.height / 2 - startY) * ease + (sauce ? 45 : -55) * curve;
      const size = destination.width + (origin.width - destination.width) * (1 - t) ** 3;
      const angle = (sauce ? 16 : -22) * curve;
      image.style.opacity = sauce ? 1 : clamp(t * 5);
      image.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) scale(${size / 100}) rotate(${angle}deg)`;
    });
  };
}
