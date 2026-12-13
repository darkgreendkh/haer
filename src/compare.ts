const PRESETS = [
  { id: 'A', label: 'A 柔和水彩' },
  { id: 'B', label: 'B 更淡更透' },
  { id: 'C', label: 'C 更清晰' },
] as const;

const row = document.getElementById('row') as HTMLDivElement;
for (const p of PRESETS) {
  const cell = document.createElement('div');
  cell.className = 'cell';
  const frame = document.createElement('iframe');
  frame.src = `/?style=${p.id}&still=1`;
  frame.title = p.label;
  const label = document.createElement('div');
  label.className = 'label';
  label.textContent = p.label;
  cell.append(frame, label);
  row.appendChild(cell);
}
