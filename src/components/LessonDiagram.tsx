import { LessonDiagramId } from '../cube/lessons';

interface LessonDiagramProps {
  id: LessonDiagramId;
}

const WHITE = '#edeae2';
const YELLOW = '#dca322';
const RED = '#b91c2e';
const GREEN = '#15804d';
const BLUE = '#1a4fa8';
const DIM = 'rgba(130, 138, 156, 0.24)';

/**
 * Crisp 3×3 top-view or side-layer architectural diagram so beginners
 * grasp the visual goal of each stage in a single glance.
 */
export function LessonDiagram({ id }: LessonDiagramProps) {
  if (id === 'overview') {
    // 3-layer stacked diagram: Top -> Middle -> Bottom
    return (
      <svg viewBox="0 0 64 64" className="lesson-svg" aria-hidden="true">
        <rect x="10" y="10" width="44" height="12" rx="4" fill={WHITE} />
        <rect x="10" y="26" width="44" height="12" rx="4" fill={GREEN} opacity="0.88" />
        <rect x="10" y="42" width="44" height="12" rx="4" fill={YELLOW} />
      </svg>
    );
  }

  if (id === 'middle-edges') {
    // Side view showing Top (White) + Middle (Green/Red) solved, Bottom dimmed
    return (
      <svg viewBox="0 0 64 64" className="lesson-svg" aria-hidden="true">
        {[0, 1, 2].map((col) => (
          <rect
            key={`t-${col}`}
            x={8 + col * 17}
            y={8}
            width="14"
            height="14"
            rx="3.5"
            fill={WHITE}
          />
        ))}
        <rect x="8" y="25" width="14" height="14" rx="3.5" fill={GREEN} />
        <rect x="25" y="25" width="14" height="14" rx="3.5" fill={GREEN} />
        <rect
          x="42"
          y="25"
          width="14"
          height="14"
          rx="3.5"
          fill={RED}
          stroke={YELLOW}
          strokeWidth="2"
        />
        {[0, 1, 2].map((col) => (
          <rect
            key={`b-${col}`}
            x={8 + col * 17}
            y={42}
            width="14"
            height="14"
            rx="3.5"
            fill={DIM}
          />
        ))}
      </svg>
    );
  }

  // 3×3 top-face grid diagrams
  const cells: string[] = Array(9).fill(DIM);
  let accentIdx: number | null = null;

  switch (id) {
    case 'white-cross':
      cells[1] = WHITE;
      cells[3] = WHITE;
      cells[4] = WHITE;
      cells[5] = WHITE;
      cells[7] = WHITE;
      accentIdx = 7;
      break;
    case 'white-corners':
      cells.fill(WHITE);
      accentIdx = 8;
      break;
    case 'yellow-cross':
      cells[1] = YELLOW;
      cells[3] = YELLOW;
      cells[4] = YELLOW;
      cells[5] = YELLOW;
      cells[7] = YELLOW;
      break;
    case 'align-edges':
      cells[1] = BLUE;
      cells[3] = RED;
      cells[4] = YELLOW;
      cells[5] = GREEN;
      cells[7] = YELLOW;
      accentIdx = 5;
      break;
    case 'position-corners':
      cells[1] = YELLOW;
      cells[3] = YELLOW;
      cells[4] = YELLOW;
      cells[5] = YELLOW;
      cells[7] = YELLOW;
      cells[0] = BLUE;
      cells[2] = RED;
      cells[6] = GREEN;
      cells[8] = YELLOW;
      accentIdx = 8;
      break;
    case 'finish-corners':
      cells.fill(YELLOW);
      accentIdx = 8;
      break;
  }

  return (
    <svg viewBox="0 0 64 64" className="lesson-svg" aria-hidden="true">
      {cells.map((fill, i) => {
        const r = Math.floor(i / 3);
        const c = i % 3;
        return (
          <rect
            key={i}
            x={8 + c * 17}
            y={8 + r * 17}
            width="14"
            height="14"
            rx="3.5"
            fill={fill}
            stroke={accentIdx === i ? '#f59e0b' : 'none'}
            strokeWidth={accentIdx === i ? '2.2' : '0'}
          />
        );
      })}
    </svg>
  );
}
