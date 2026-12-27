import React, { useRef } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  GripVertical,
} from 'lucide-react';
import { Button, Checkbox } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

export interface QuestionCardPositionBarProps {
  quizPosition: {
    index: number;
    total: number;
    label?: string;
    selected?: boolean;
    onToggleSelected?: (options?: { shiftKey?: boolean }) => void;
    dragHandle?: boolean;
    isDragging?: boolean;
    extraHeaderActions?: React.ReactNode;
    onMoveUp?: () => void;
    onMoveDown?: () => void;
  };
  collapsed: boolean;
  isSurfaceHovered: boolean;
  onToggleCollapsed?: () => void;
}

export function QuestionCardPositionBar({
  quizPosition,
  collapsed,
  isSurfaceHovered,
  onToggleCollapsed,
}: QuestionCardPositionBarProps): React.ReactElement {
  const lastCheckboxShiftKeyRef = useRef(false);

  return (
    <div
      className={cn(
        'rounded-t-xl',
        collapsed ? '-mx-5 -mt-3.5 px-5 pt-3.5 mb-2.5' : '-mx-5 -mt-5 px-5 pt-5 mb-3',
        quizPosition.dragHandle &&
          (quizPosition.isDragging ? 'cursor-grabbing' : 'cursor-grab'),
      )}
    >
      <div
        className={cn(
          'flex items-center justify-between gap-2 border-b border-[var(--border-color)]',
          collapsed ? 'pb-2' : 'pb-2.5',
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          {quizPosition.onToggleSelected && (
            <span
              data-no-card-toggle="true"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center"
            >
              <Checkbox
                checked={Boolean(quizPosition.selected)}
                onClick={(e) => {
                  lastCheckboxShiftKeyRef.current = e.shiftKey;
                }}
                onChange={(e) => {
                  const shiftKey =
                    lastCheckboxShiftKeyRef.current ||
                    Boolean((e.nativeEvent as MouseEvent | undefined)?.shiftKey);
                  lastCheckboxShiftKeyRef.current = false;
                  quizPosition.onToggleSelected?.({ shiftKey });
                }}
                ariaLabel={`Select question #${quizPosition.label ?? quizPosition.index + 1}`}
              />
            </span>
          )}
          {quizPosition.dragHandle && (
            <GripVertical
              className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] opacity-70 cursor-grab active:cursor-grabbing"
              aria-hidden="true"
            />
          )}
          <span className="tabular-nums text-base font-semibold leading-none text-[var(--text-primary)]">
            {quizPosition.label ?? quizPosition.index + 1}
          </span>
        </div>
        {(quizPosition.onMoveUp ||
          quizPosition.onMoveDown ||
          quizPosition.extraHeaderActions ||
          onToggleCollapsed) && (
          <div className="flex items-center gap-1">
            {quizPosition.extraHeaderActions}
            {quizPosition.onMoveUp && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={quizPosition.index <= 0}
                onClick={quizPosition.onMoveUp}
                aria-label={`Move question #${quizPosition.index + 1} up`}
                title="Move question up"
                className="h-7 w-7"
              >
                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            )}
            {quizPosition.onMoveDown && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={quizPosition.index >= quizPosition.total - 1}
                onClick={quizPosition.onMoveDown}
                aria-label={`Move question #${quizPosition.index + 1} down`}
                title="Move question down"
                className="h-7 w-7"
              >
                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            )}
            {onToggleCollapsed && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onToggleCollapsed}
                aria-expanded={!collapsed}
                aria-label={
                  collapsed
                    ? `Expand question #${quizPosition.index + 1}`
                    : `Collapse question #${quizPosition.index + 1}`
                }
                title={collapsed ? 'Expand question' : 'Collapse question'}
                className={cn(
                  'h-7 gap-1 px-2 text-xs',
                  isSurfaceHovered &&
                    'border-[var(--cream-border)] bg-[var(--cream-surface-soft)] text-[var(--text-primary)]',
                )}
              >
                {collapsed ? (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Expand</span>
                  </>
                ) : (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Collapse</span>
                  </>
                )}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
