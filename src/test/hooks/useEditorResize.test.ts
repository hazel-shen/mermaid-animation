import { createElement } from 'react';
import { cleanup, createEvent, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useEditorResize } from '../../hooks/useEditorResize';

const renderResizeHandle = (initialWidth = 320) => {
  const hook = renderHook(() => useEditorResize(initialWidth));
  const { getByRole } = render(createElement('button', {
    onMouseDown: event => hook.result.current.handleResizeStart(event),
  }, 'Resize editor'));
  const handle = getByRole('button', { name: 'Resize editor' });

  const startResize = (clientX = 300) => {
    const event = createEvent.mouseDown(handle, { clientX });
    fireEvent(handle, event);
    return event;
  };

  return { ...hook, startResize };
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.style.removeProperty('cursor');
  document.body.style.removeProperty('user-select');
});

describe('useEditorResize – handleResizeStart', () => {
  it('prevents the default mouse action', () => {
    const { startResize } = renderResizeHandle();
    expect(startResize().defaultPrevented).toBe(true);
  });

  it('sets isResizingRef to true', () => {
    const { result, startResize } = renderResizeHandle();
    startResize();
    expect(result.current.isResizingRef.current).toBe(true);
  });

  it('sets the drag cursor and disables text selection', () => {
    const { startResize } = renderResizeHandle();
    startResize();
    expect(document.body.style.cursor).toBe('col-resize');
    expect(document.body.style.userSelect).toBe('none');
  });

  it('removes the previous listener before starting another drag', () => {
    document.body.style.cursor = 'crosshair';
    const { result, startResize } = renderResizeHandle();
    const addListener = vi.spyOn(window, 'addEventListener');
    const removeListener = vi.spyOn(window, 'removeEventListener');
    startResize();
    const previousMoveListener = addListener.mock.calls.find(([type]) => type === 'mousemove')?.[1];
    fireEvent.mouseMove(window, { clientX: 350 });
    expect(result.current.editorWidth).toBe(370);

    startResize(400);
    expect(previousMoveListener).toBeDefined();
    expect(removeListener).toHaveBeenCalledWith('mousemove', previousMoveListener);
    fireEvent.mouseMove(window, { clientX: 430 });
    expect(result.current.editorWidth).toBe(400);
    fireEvent.mouseUp(window);
    expect(document.body.style.cursor).toBe('crosshair');
  });
});

describe('useEditorResize – mousemove', () => {
  it('updates editorWidth by the drag delta', () => {
    const { result, startResize } = renderResizeHandle();
    startResize();
    fireEvent.mouseMove(window, { clientX: 350 });
    expect(result.current.editorWidth).toBe(370);
  });

  it('clamps width to minimum 180', () => {
    const { result, startResize } = renderResizeHandle();
    startResize();
    fireEvent.mouseMove(window, { clientX: 0 });
    expect(result.current.editorWidth).toBe(180);
  });

  it('clamps width to maximum 600', () => {
    const { result, startResize } = renderResizeHandle();
    startResize();
    fireEvent.mouseMove(window, { clientX: 900 });
    expect(result.current.editorWidth).toBe(600);
  });
});

describe('useEditorResize – ending a drag', () => {
  it.each(['mouseup', 'blur'])('stops updating width and restores body styles on %s', eventType => {
    document.body.style.setProperty('cursor', 'crosshair', 'important');
    document.body.style.userSelect = 'text';
    const { result, startResize } = renderResizeHandle();
    startResize();
    fireEvent.mouseMove(window, { clientX: 340 });
    expect(result.current.editorWidth).toBe(360);

    fireEvent(window, new Event(eventType));
    expect(result.current.isResizingRef.current).toBe(false);
    expect(document.body.style.cursor).toBe('crosshair');
    expect(document.body.style.getPropertyPriority('cursor')).toBe('important');
    expect(document.body.style.userSelect).toBe('text');
    fireEvent.mouseMove(window, { clientX: 900 });
    expect(result.current.editorWidth).toBe(360);
  });

  it('removes the drag listeners and restores body styles on unmount', () => {
    const { result, startResize, unmount } = renderResizeHandle();
    const addListener = vi.spyOn(window, 'addEventListener');
    const removeListener = vi.spyOn(window, 'removeEventListener');
    startResize();
    const resizeRef = result.current.isResizingRef;
    unmount();

    for (const type of ['mousemove', 'mouseup', 'blur']) {
      const listener = addListener.mock.calls.find(([eventType]) => eventType === type)?.[1];
      expect(listener).toBeDefined();
      expect(removeListener).toHaveBeenCalledWith(type, listener);
    }
    expect(resizeRef.current).toBe(false);
    expect(document.body.style.cursor).toBe('');
    expect(document.body.style.userSelect).toBe('');
  });
});
