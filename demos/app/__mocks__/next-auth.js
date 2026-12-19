// Simple mock implementation for next-auth
export const SessionProvider = ({ children, ...props }) => {
  return (
    <div 
      data-testid="session-provider"
      data-props={JSON.stringify(props)}
    >
      {children}
    </div>
  );
};

export const signIn = jest.fn();
export const signOut = jest.fn();
export const useSession = jest.fn();

export default {
  SessionProvider,
  signIn,
  signOut,
  useSession,
};
