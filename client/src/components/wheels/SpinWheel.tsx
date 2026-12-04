import { useEffect, useRef, useState } from 'react';
import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
} from 'motion/react';
import { playTick } from '../../lib/audio';

export interface WheelItem {
  id: string;
  label: string;
}

export interface WheelSpin {
  winnerId: string;
  token: number;
  startedAt: string;
  durationMs: number;
}

export interface SpinWheelProps {
  items: WheelItem[];
  spin: WheelSpin | null;
  restingWinnerId?: string | null;
  soundEnabled?: boolean;
  emptyLabel?: string;
  className?: string;
}

const SIZE = 400;
const CENTER = SIZE / 2;
const RADIUS = CENTER - 8;
const COLORS = [
  '#f59e0b',
  '#ef4444',
  '#3b82f6',
  '#22c55e',
  '#a855f7',
  '#f97316',
  '#14b8a6',
  '#eab308',
  '#ec4899',
  '#0ea5e9',
];

function normalizeAngle(value: number): number {
  return ((value % 360) + 360) % 360;
}

function polar(angleDegrees: number, radius: number) {
  const radians = ((angleDegrees - 90) * Math.PI) / 180;
  return {
    x: CENTER + radius * Math.cos(radians),
    y: CENTER + radius * Math.sin(radians),
  };
}

function truncateLabel(label: string, maxLength = 20): string {
  return label.length > maxLength
    ? `${label.slice(0, maxLength - 1)}…`
    : label;
}

export function SpinWheel({
  items,
  spin,
  restingWinnerId,
  soundEnabled = false,
  emptyLabel = 'Sin participantes',
  className = '',
}: SpinWheelProps) {
  const rotation = useMotionValue(0);
  const pointerRotation = useMotionValue(0);
  const [spinning, setSpinning] = useState(false);
  const itemsRef = useRef(items);
  const soundEnabledRef = useRef(soundEnabled);
  const lastTickRef = useRef<number | null>(null);
  const pointerAnimationRef = useRef<{ stop: () => void } | null>(null);

  itemsRef.current = items;
  soundEnabledRef.current = soundEnabled;

  useMotionValueEvent(rotation, 'change', (latest) => {
    const currentItems = itemsRef.current;
    if (currentItems.length < 2) {
      return;
    }

    const segmentAngle = 360 / currentItems.length;
    const index = Math.floor(normalizeAngle(latest) / segmentAngle);

    if (lastTickRef.current !== null && index !== lastTickRef.current) {
      if (soundEnabledRef.current) {
        playTick();
      }
      pointerAnimationRef.current?.stop();
      pointerRotation.set(7);
      pointerAnimationRef.current = animate(pointerRotation, 0, {
        type: 'spring',
        stiffness: 600,
        damping: 18,
      });
    }

    lastTickRef.current = index;
  });

  useEffect(() => {
    if (spin) {
      return;
    }
    if (!restingWinnerId) {
      return;
    }

    const index = items.findIndex((item) => item.id === restingWinnerId);
    if (index < 0) {
      return;
    }

    const segmentAngle = 360 / items.length;
    const winnerCenter =
      items.length === 1 ? 0 : index * segmentAngle + segmentAngle / 2;
    const desired = normalizeAngle(360 - winnerCenter);
    const current = rotation.get();
    const currentNormalized = normalizeAngle(current);
    let delta = desired - currentNormalized;
    if (delta < 0) {
      delta += 360;
    }

    if (delta > 0.01) {
      rotation.set(current + delta);
    }
  }, [restingWinnerId, items, rotation, spin]);

  useEffect(() => {
    if (!spin) {
      return;
    }

    const list = itemsRef.current;
    const index = list.findIndex((item) => item.id === spin.winnerId);
    if (index < 0) {
      return;
    }

    const segmentAngle = 360 / list.length;
    const current = rotation.get();
    const currentNormalized = normalizeAngle(current);
    const winnerCenter =
      list.length === 1 ? 0 : index * segmentAngle + segmentAngle / 2;
    const desired = normalizeAngle(360 - winnerCenter);
    let delta = desired - currentNormalized;
    if (delta <= 0) {
      delta += 360;
    }

    const extraTurns = 6 + Math.floor(Math.random() * 3);
    const target = current + extraTurns * 360 + delta;
    const elapsed = Math.max(0, Date.now() - new Date(spin.startedAt).getTime());
    const remainingMs = Math.max(300, spin.durationMs - elapsed);

    lastTickRef.current = Math.floor(currentNormalized / segmentAngle);
    setSpinning(true);

    const controls = animate(rotation, target, {
      duration: remainingMs / 1000,
      ease: [0.12, 0.78, 0.05, 1],
      onComplete: () => setSpinning(false),
    });

    return () => {
      controls.stop();
      setSpinning(false);
    };
  }, [spin?.token, rotation]);

  const segmentAngle = items.length > 0 ? 360 / items.length : 360;
  const fontSize = Math.max(10, Math.min(17, 200 / Math.max(5, items.length)));

  return (
    <div className={`relative aspect-square ${className}`}>
      <div className="absolute inset-0 rounded-full bg-slate-950/40 shadow-[0_30px_80px_rgba(0,0,0,0.55)]" />

      <div className="absolute inset-0" style={{ perspective: '1200px' }}>
        <div
          className="h-full w-full"
          style={{ transform: 'rotateX(8deg)', transformStyle: 'preserve-3d' }}
        >
          <motion.div
            className={`h-full w-full transition-[filter] duration-300 ${
              spinning ? 'blur-[0.8px]' : 'blur-0'
            }`}
            style={{ rotate: rotation }}
          >
            {items.length === 0 ? (
              <div className="flex h-full w-full items-center justify-center rounded-full border-8 border-dashed border-amber-200/30 bg-slate-950/60">
                <p className="max-w-[60%] text-center text-sm font-semibold text-white/50">
                  {emptyLabel}
                </p>
              </div>
            ) : (
              <svg
                viewBox={`0 0 ${SIZE} ${SIZE}`}
                className="h-full w-full drop-shadow-2xl"
                role="img"
                aria-label="Ruleta"
              >
                {items.length === 1 ? (
                  <>
                    <circle
                      cx={CENTER}
                      cy={CENTER}
                      r={RADIUS}
                      fill={COLORS[0]}
                      stroke="rgba(15, 23, 42, 0.35)"
                      strokeWidth="1.5"
                    />
                    <text
                      x={CENTER}
                      y={CENTER - RADIUS * 0.55}
                      fill="#ffffff"
                      fontSize={Math.max(14, fontSize)}
                      fontWeight={700}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      style={{
                        paintOrder: 'stroke',
                        stroke: 'rgba(15, 23, 42, 0.5)',
                        strokeWidth: 3,
                      }}
                    >
                      {truncateLabel(items[0].label)}
                    </text>
                  </>
                ) : (
                  items.map((item, index) => {
                    const start = index * segmentAngle;
                    const end = start + segmentAngle;
                    const startPoint = polar(start, RADIUS);
                    const endPoint = polar(end, RADIUS);
                    const largeArc = segmentAngle > 180 ? 1 : 0;
                    const mid = start + segmentAngle / 2;
                    const textPoint = polar(mid, RADIUS * 0.65);

                    return (
                      <g key={item.id}>
                        <path
                          d={`M ${CENTER} ${CENTER} L ${startPoint.x} ${startPoint.y} A ${RADIUS} ${RADIUS} 0 ${largeArc} 1 ${endPoint.x} ${endPoint.y} Z`}
                          fill={COLORS[index % COLORS.length]}
                          stroke="rgba(15, 23, 42, 0.35)"
                          strokeWidth="1.5"
                        />
                        <text
                          x={textPoint.x}
                          y={textPoint.y}
                          fill="#ffffff"
                          fontSize={fontSize}
                          fontWeight={700}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          transform={`rotate(${mid}, ${textPoint.x}, ${textPoint.y})`}
                          style={{
                            paintOrder: 'stroke',
                            stroke: 'rgba(15, 23, 42, 0.5)',
                            strokeWidth: 3,
                          }}
                        >
                          {truncateLabel(item.label)}
                        </text>
                      </g>
                    );
                  })
                )}
                <circle
                  cx={CENTER}
                  cy={CENTER}
                  r={RADIUS}
                  fill="none"
                  stroke="rgba(253, 230, 138, 0.9)"
                  strokeWidth="10"
                />
              </svg>
            )}
          </motion.div>
        </div>
      </div>

      <div className="pointer-events-none absolute inset-0 rounded-full ring-4 ring-amber-200/25" />
      <div className="pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(circle_at_30%_18%,rgba(255,255,255,0.2),transparent_38%)]" />

      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="flex h-[22%] w-[22%] items-center justify-center rounded-full border-4 border-amber-200/80 bg-slate-950/90 text-2xl font-black text-amber-200 shadow-xl">
          ?
        </div>
      </div>

      <div className="absolute left-1/2 top-0 z-20 -translate-x-1/2 -translate-y-1">
        <motion.div
          style={{ rotate: pointerRotation, transformOrigin: '50% 0%' }}
        >
          <div className="h-0 w-0 border-x-[14px] border-t-[26px] border-x-transparent border-t-amber-300 drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]" />
        </motion.div>
      </div>
    </div>
  );
}
