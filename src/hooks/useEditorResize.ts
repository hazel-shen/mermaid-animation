import { useState, useRef, useCallback, useEffect } from 'react';

interface UseEditorResizeReturn {
  editorWidth: number;
  isResizingRef: React.MutableRefObject<boolean>;
  handleResizeStart: (e: React.MouseEvent) => void;
}

export const useEditorResize = (initialWidth = 320): UseEditorResizeReturn => {
  const [editorWidth, setEditorWidth] = useState(initialWidth);
  const isResizingRef = useRef(false);
  const cleanupResizeRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanupResizeRef.current?.(), []);

  const handleResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    cleanupResizeRef.current?.();

    const startX = e.clientX;
    const bodyStyle = document.body.style;
    const previousCursor = bodyStyle.cursor;
    const previousCursorPriority = bodyStyle.getPropertyPriority('cursor');
    const previousUserSelect = bodyStyle.userSelect;
    const previousUserSelectPriority = bodyStyle.getPropertyPriority('user-select');

    const onMove = (ev: MouseEvent) => {
      const delta = ev.clientX - startX;
      setEditorWidth(Math.min(Math.max(editorWidth + delta, 180), 600));
    };
    const endResize = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', endResize);
      window.removeEventListener('blur', endResize);
      bodyStyle.setProperty('cursor', previousCursor, previousCursorPriority);
      bodyStyle.setProperty('user-select', previousUserSelect, previousUserSelectPriority);
      isResizingRef.current = false;
      cleanupResizeRef.current = null;
    };

    isResizingRef.current = true;
    cleanupResizeRef.current = endResize;
    bodyStyle.cursor = 'col-resize';
    bodyStyle.userSelect = 'none';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', endResize);
    window.addEventListener('blur', endResize);
  }, [editorWidth]);

  return { editorWidth, isResizingRef, handleResizeStart };
};
