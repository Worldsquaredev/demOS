import * as React from 'react';

declare global {
  namespace JSX {
    interface IntrinsicElements {
      [elemName: string]: any;
    }
  }
  
  namespace React {
    // Component types
    type FC<P = {}> = React.FunctionComponent<P>;
    interface FunctionComponent<P = {}> {
      (props: P, context?: any): React.ReactElement<any, any> | null;
      displayName?: string;
      defaultProps?: Partial<P>;
    }
    
    // Element types
    type ReactElement<P = any, T extends string | React.JSXElementConstructor<any> = string | React.JSXElementConstructor<any>> = {
      type: T;
      props: P;
      key: React.Key | null;
    };
    type Key = string | number;
    type JSXElementConstructor<P> = (props: P) => React.ReactElement<any, any> | null;
    type ReactNode = React.ReactElement | string | number | boolean | null | undefined;
    
    // Hook types
    function useState<T>(initialState: T | (() => T)): [T, (newState: T | ((prevState: T) => T)) => void];
    function useEffect(effect: () => void | (() => void), deps?: readonly any[]): void;
    function useContext<T>(context: React.Context<T>): T;
    function useReducer<R extends React.Reducer<any, any>, I>(
      reducer: R,
      initializerArg: I & React.ReducerState<R>,
      initializer: (arg: I & React.ReducerState<R>) => React.ReducerState<R>
    ): [React.ReducerState<R>, React.Dispatch<React.ReducerAction<R>>];
    function useCallback<T extends (...args: any[]) => any>(callback: T, deps: readonly any[]): T;
    function useMemo<T>(factory: () => T, deps: readonly any[] | undefined): T;
    function useRef<T = undefined>(): React.MutableRefObject<T | undefined>;
    function useRef<T>(initialValue: T): React.MutableRefObject<T>;
    
    // Context API
    interface Context<T> {
      Provider: React.Provider<T>;
      Consumer: React.Consumer<T>;
      displayName?: string;
    }
    interface Provider<T> {
      (props: { value: T; children: React.ReactNode }): React.ReactElement | null;
    }
    interface Consumer<T> {
      (props: { children: (value: T) => React.ReactNode }): React.ReactElement | null;
    }
    function createContext<T>(defaultValue: T): React.Context<T>;
    
    // Ref types
    interface MutableRefObject<T> {
      current: T;
    }
    interface Reducer<S, A> {
      (prevState: S, action: A): S;
    }
    type Dispatch<A> = (value: A) => void;
    type ReducerState<R extends React.Reducer<any, any>> = R extends React.Reducer<infer S, any> ? S : never;
    type ReducerAction<R extends React.Reducer<any, any>> = R extends React.Reducer<any, infer A> ? A : never;
  }
}
