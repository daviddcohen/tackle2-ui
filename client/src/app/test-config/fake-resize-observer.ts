/**
 * A stand-in for `ResizeObserver`, which jsdom lacks. `installFakeResizeObserver`
 * puts it on `window` and returns the observers created since, the elements
 * each one observes, and `resize(element)` to call the callbacks of the
 * observers watching `element` (set the sizes it reads first). Call
 * `restore()` after the test.
 */
export interface FakeResizeObserver {
  observed: Element[];
  isDisconnected: boolean;
}

export const installFakeResizeObserver = () => {
  const observers: FakeResizeObserver[] = [];
  const callbacks = new Map<FakeResizeObserver, ResizeObserverCallback>();
  const previous = window.ResizeObserver;
  class Fake implements ResizeObserver {
    private readonly state: FakeResizeObserver = {
      observed: [],
      isDisconnected: false,
    };
    constructor(callback: ResizeObserverCallback) {
      observers.push(this.state);
      callbacks.set(this.state, callback);
    }
    observe(target: Element) {
      this.state.observed.push(target);
    }
    unobserve(target: Element) {
      this.state.observed = this.state.observed.filter(
        (element) => element !== target
      );
    }
    disconnect() {
      this.state.observed = [];
      this.state.isDisconnected = true;
    }
  }
  window.ResizeObserver = Fake;
  return {
    observers,
    resize: (element: Element) => {
      observers
        .filter((observer) => observer.observed.includes(element))
        .forEach((observer) =>
          callbacks.get(observer)?.(
            [{ target: element } as ResizeObserverEntry],
            {} as ResizeObserver
          )
        );
    },
    restore: () => {
      window.ResizeObserver = previous;
    },
  };
};
