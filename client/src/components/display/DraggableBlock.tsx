import {
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  motion,
  useDragControls,
  useMotionValue,
  useTransform,
} from 'motion/react';

interface DraggableBlockProps {
  storageKey: string;
  constraintsRef: RefObject<HTMLElement | null>;
  resetToken: number;
  className?: string;
  children: ReactNode;
}

const STORAGE_PREFIX = 'ruleta:display-layout:';
const MIN_SCALE = 0.5;
const MAX_SCALE = 2;

interface StoredPosition {
  x: number;
  y: number;
  scale?: number;
}

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));
}

export function DraggableBlock({
  storageKey,
  constraintsRef,
  resetToken,
  className = '',
  children,
}: DraggableBlockProps) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const scale = useMotionValue(1);
  const handleScale = useTransform(scale, (value) => 1 / value);
  const blockRef = useRef<HTMLDivElement | null>(null);
  const dragControls = useDragControls();

  function persist() {
    window.localStorage.setItem(
      `${STORAGE_PREFIX}${storageKey}`,
      JSON.stringify({ x: x.get(), y: y.get(), scale: scale.get() }),
    );
  }

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${storageKey}`);
      if (!raw) {
        return;
      }
      const parsed = JSON.parse(raw) as Partial<StoredPosition>;
      x.set(typeof parsed.x === 'number' ? parsed.x : 0);
      y.set(typeof parsed.y === 'number' ? parsed.y : 0);
      scale.set(
        typeof parsed.scale === 'number' ? clampScale(parsed.scale) : 1,
      );
    } catch {
      // Si la posición guardada no es válida, se usa la original.
    }
  }, [storageKey, x, y, scale]);

  useEffect(() => {
    if (resetToken === 0) {
      return;
    }
    x.set(0);
    y.set(0);
    scale.set(1);
    window.localStorage.removeItem(`${STORAGE_PREFIX}${storageKey}`);
  }, [resetToken, storageKey, x, y, scale]);

  function handleDragEnd() {
    persist();
  }

  function handleResizeStart(event: ReactPointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();

    const rect = blockRef.current?.getBoundingClientRect();
    if (!rect) {
      return;
    }

    const startScale = scale.get();
    const baseWidth = Math.max(80, rect.width / startScale);
    const startX = event.clientX;
    const startY = event.clientY;

    function handlePointerMove(moveEvent: PointerEvent) {
      const delta = Math.max(
        moveEvent.clientX - startX,
        moveEvent.clientY - startY,
      );
      scale.set(clampScale(startScale + delta / baseWidth));
    }

    function handlePointerUp() {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      persist();
    }

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
  }

  return (
    <motion.div
      ref={blockRef}
      drag
      dragListener={false}
      dragControls={dragControls}
      dragConstraints={constraintsRef}
      dragElastic={0.04}
      dragMomentum={false}
      onPointerDown={(event) => {
        if (event.button !== 0) {
          return;
        }
        dragControls.start(event);
      }}
      onDragEnd={handleDragEnd}
      whileDrag={{ zIndex: 40 }}
      style={{ x, y }}
      className={`relative cursor-grab active:cursor-grabbing ${className}`}
    >
      <motion.div style={{ scale }} className="relative">
        {children}

        <motion.button
          type="button"
          aria-label="Redimensionar"
          title="Redimensionar"
          onPointerDown={handleResizeStart}
          style={{ scale: handleScale }}
          className="absolute bottom-1 right-1 z-30 flex h-9 w-9 touch-none items-center justify-center rounded-full border border-amber-200/70 bg-slate-950/90 text-amber-200 shadow-lg transition hover:bg-slate-800"
        >
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M8 20H4v-4" />
            <path d="M20 8V4h-4" />
            <path d="M4 20l6-6" />
            <path d="M20 4l-6 6" />
          </svg>
        </motion.button>
      </motion.div>
    </motion.div>
  );
}
