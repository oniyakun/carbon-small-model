import type { Transition, Variants } from "motion/react";

export const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
export const EASE_IN_OUT: [number, number, number, number] = [0.4, 0, 0.2, 1];

export const DUR = {
  press: 0.18,
  hover: 0.3,
  enter: 0.5,
  page: 0.62,
} as const;

export const RISE = {
  sm: 8,
  md: 14,
  lg: 20,
} as const;

export const SPRING: { soft: Transition; snappy: Transition } = {
  soft: { type: "spring", stiffness: 130, damping: 20, mass: 0.9 },
  snappy: { type: "spring", stiffness: 175, damping: 22 },
};

export const STAGGER_STEP = 0.045;

export const pageTransition: Transition = { duration: DUR.page, ease: EASE_OUT };

export const riseTransition: Transition = { duration: DUR.enter, ease: EASE_OUT };

export const hoverTransition: Transition = {
  type: "spring",
  stiffness: 160,
  damping: 20,
  mass: 0.8,
};

export const overlayTransition: Transition = { duration: 0.24, ease: EASE_OUT };

export const listContainer: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: STAGGER_STEP, delayChildren: 0.02 } },
};

export const listItem: Variants = {
  hidden: { opacity: 0, y: RISE.md },
  show: { opacity: 1, y: 0, transition: riseTransition },
};

export const popIn: Variants = {
  hidden: { opacity: 0, y: 6, scale: 0.97 },
  show: { opacity: 1, y: 0, scale: 1, transition: SPRING.snappy },
  exit: { opacity: 0, y: 4, scale: 0.98, transition: { duration: DUR.press } },
};
