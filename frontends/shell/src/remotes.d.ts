// Types of the components the remote micro frontends expose (resolved at runtime by Module Federation).
declare module 'quizHost/App' {
  const App: () => import('react').JSX.Element;
  export default App;
}
declare module 'quizPlayer/App' {
  const App: () => import('react').JSX.Element;
  export default App;
}
