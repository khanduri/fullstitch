// Fills #bands with solid, distinct colour bands that tests can sample.
const script = document.currentScript;
const container = document.getElementById('bands');
const height = Number(script.dataset.height);
const stickyAfter = script.dataset.stickyAfter ? Number(script.dataset.stickyAfter) : -1;
let count = 0;

function bandColor(i) {
  return `rgb(${(i * 37 + 20) % 200}, ${(i * 91 + 60) % 200}, ${(i * 53 + 40) % 200})`;
}

window.addBands = (n) => {
  for (let k = 0; k < n; k++, count++) {
    if (count === stickyAfter) {
      const sticky = document.createElement('div');
      sticky.className = 'sticky';
      container.append(sticky);
    }
    const band = document.createElement('div');
    band.className = 'band';
    band.style.height = `${height}px`;
    band.style.background = bandColor(count);
    container.append(band);
  }
};

window.addBands(Number(script.dataset.count));
