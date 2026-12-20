import { useRef } from 'react';
import type { DragEvent, MouseEvent, PointerEvent } from 'react';

const MOUSE_DRAG_THRESHOLD = 6;

type DragStart = {
  pointerId: number;
  x: number;
  y: number;
  scrollLeft: number;
  active: boolean;
};

export function useMouseDragScroll<T extends HTMLElement>() {
  const mouseDrag = useRef<DragStart | null>(null);
  const suppressClick = useRef(false);

  const startMouseDrag = (event: PointerEvent<T>) => {
    suppressClick.current = false;
    const scroller = event.currentTarget;
    if (event.pointerType !== 'mouse' || event.button !== 0 || scroller.scrollWidth <= scroller.clientWidth) return;

    const scrollLeft = scroller.scrollLeft;
    // Stop settling at the current position when the user grabs the scroller again.
    scroller.dataset.mouseDrag = 'pressed';
    scroller.scrollLeft = scrollLeft;
    mouseDrag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      scrollLeft,
      active: false,
    };
  };

  const endMouseDrag = (event: PointerEvent<T>) => {
    if (mouseDrag.current?.pointerId !== event.pointerId) return;
    mouseDrag.current = null;
    delete event.currentTarget.dataset.mouseDrag;
  };

  const moveMouseDrag = (event: PointerEvent<T>) => {
    const drag = mouseDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if ((event.buttons & 1) === 0) {
      endMouseDrag(event);
      return;
    }

    const scroller = event.currentTarget;
    const deltaX = event.clientX - drag.x;
    if (!drag.active) {
      const distance = Math.abs(deltaX);
      if (distance < MOUSE_DRAG_THRESHOLD || distance <= Math.abs(event.clientY - drag.y)) return;
      scroller.setPointerCapture(event.pointerId);
      scroller.dataset.mouseDrag = 'dragging';
      drag.active = true;
      suppressClick.current = true;
    }
    event.preventDefault();
    scroller.scrollLeft = drag.scrollLeft - deltaX;
  };

  return {
    'data-mouse-drag-scroll': '',
    onPointerDown: startMouseDrag,
    onPointerMove: moveMouseDrag,
    onPointerUp: endMouseDrag,
    onPointerCancel: endMouseDrag,
    onLostPointerCapture: endMouseDrag,
    onPointerLeave: (event: PointerEvent<T>) => {
      if (!mouseDrag.current?.active) endMouseDrag(event);
    },
    onDragStart: (event: DragEvent<T>) => {
      if (mouseDrag.current) event.preventDefault();
    },
    onClickCapture: (event: MouseEvent<T>) => {
      if (!suppressClick.current || event.detail === 0) return;
      suppressClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
