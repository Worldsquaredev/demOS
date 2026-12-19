import { RefObject, useCallback, useEffect, useRef, useState } from 'react';

type UseIntersectionObserverOptions = {
  root?: Element | Document | null;
  rootMargin?: string;
  threshold?: number | number[];
};

type UseIntersectionObserverReturn<T extends HTMLElement> = {
  ref: (node: T | null) => void;
  isIntersecting: boolean;
  entry: IntersectionObserverEntry | null;
  observer: IntersectionObserver | null;
};

export function useIntersectionObserver<T extends HTMLElement = HTMLElement>(
  options: UseIntersectionObserverOptions = {}
): UseIntersectionObserverReturn<T> {
  const {
    root = null,
    rootMargin = '0px',
    threshold = 0.1,
  } = options;

  const [entry, setEntry] = useState<IntersectionObserverEntry | null>(null);
  const [node, setNode] = useState<T | null>(null);
  const observer = useRef<IntersectionObserver | null>(null);

  const disconnect = useCallback(() => {
    if (observer.current) {
      observer.current.disconnect();
      observer.current = null;
    }
  }, []); 

  const observe = useCallback(() => {
    if (!node || observer.current) return;

    observer.current = new IntersectionObserver(
      ([firstEntry]) => {
        setEntry(firstEntry);
      },
      {
        root,
        rootMargin,
        threshold,
      }
    );

    observer.current.observe(node);
  }, [node, root, rootMargin, threshold]);

  useEffect(() => {
    observe();
    return () => {
      disconnect();
    };
  }, [observe, disconnect]);

  const ref = useCallback((node: T | null) => {
    if (node) {
      setNode(node);
    }
  }, []);

  return {
    ref,
    isIntersecting: !!entry?.isIntersecting,
    entry,
    observer: observer.current,
  };
}

export default useIntersectionObserver;
