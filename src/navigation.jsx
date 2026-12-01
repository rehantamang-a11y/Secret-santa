import { createContext, useContext, useEffect, useState } from 'react';

const NavigationContext = createContext(null);
const currentLocation = () => window.location.pathname + window.location.hash;

export function Navigation({ children }) {
  const [address, setAddress] = useState(currentLocation);

  useEffect(() => {
    const update = () => setAddress(currentLocation());
    window.addEventListener('popstate', update);
    window.addEventListener('hashchange', update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener('hashchange', update);
    };
  }, []);

  function navigate(path) {
    if (path === currentLocation()) return;
    window.history.pushState(null, '', path);
    setAddress(currentLocation());
  }

  return <NavigationContext.Provider value={{ address, navigate }}>{children}</NavigationContext.Provider>;
}

export const useNavigation = () => useContext(NavigationContext);

export function AppLink({ href, children, ...props }) {
  const { navigate } = useNavigation();
  function follow(event) {
    if (props.target || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href);
  }
  return <a {...props} href={href} onClick={follow}>{children}</a>;
}
