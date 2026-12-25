// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSubmit } from './useSubmit';

afterEach(cleanup);

describe('useSubmit', () => {
    it('ignores a second submission until the first has finished', async () => {
        let finish = () => {};
        const action = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
        const { result } = renderHook(() => useSubmit());
        // Both clicks come from the same render, before the button is disabled.
        const [, submit] = result.current;

        act(() => {
            submit(action);
            submit(action);
        });
        expect(action).toHaveBeenCalledTimes(1);
        expect(result.current[0]).toBe(true);

        await act(async () => finish());
        expect(result.current[0]).toBe(false);

        act(() => { result.current[1](action); });
        expect(action).toHaveBeenCalledTimes(2);
        await act(async () => finish());
    });

    it('takes a new submission after a failed one', async () => {
        const { result } = renderHook(() => useSubmit());

        await act(async () => {
            await expect(result.current[1](() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
        });

        expect(result.current[0]).toBe(false);
        const retry = vi.fn(async () => {});
        await act(async () => { await result.current[1](retry); });
        expect(retry).toHaveBeenCalledTimes(1);
    });
});
