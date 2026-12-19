import { createContext } from 'react';

export type CardMenuCloseReason =
  | 'trigger'
  | 'select'
  | 'outside'
  | 'escape'
  | 'scroll'
  | 'tab';

export type CardMenuOpenChangeHandler = (
  menuId: string,
  open: boolean,
  reason?: CardMenuCloseReason,
) => void;

export const CardMenuContext = createContext<CardMenuOpenChangeHandler | null>(null);
