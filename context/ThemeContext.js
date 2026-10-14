import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const THEME_STORAGE_KEY = '@prosperous_theme';

const PINK = '#E546B3';

const lightColors = {
  mode: 'light',

  // Main
  background: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceSecondary: '#F9FAFB',
  card: '#FFFFFF',

  // Text
  text: '#111111',
  textPrimary: '#111111',
  textSecondary: '#666666',
  textMuted: '#9CA3AF',
  textInverse: '#FFFFFF',

  // Brand
  primary: PINK,
  primaryDark: '#C93698',
  primaryLight: '#FFF0F8',

  // Icons
  icon: PINK,
  iconDark: '#333333',
  iconMuted: '#9CA3AF',

  // Borders
  border: '#e5e7eb62',
  borderLight: '#E5E7EB',
  skeletonBg: '#F3F4F6',

  // Inputs
  inputBackground: '#FFFFFF',
  inputText: '#111111',
  inputPlaceholder: '#9CA3AF',

  // Messages
  messageMine: PINK,
  messageMineText: '#FFFFFF',
  messageOther: '#F1F5F9',
  messageOtherText: '#111111',

  // Status
  success: '#22C55E',
  warning: '#F59E0B',
  danger: '#EF4444',
  info: '#3B82F6',

  // Overlay
  overlay: 'rgba(0,0,0,0.45)',

  // Shadows
  shadow: '#000000',

  // Common
  white: '#FFFFFF',
  black: '#000000',
};

const darkColors = {
  mode: 'dark',

  // Main
  background: '#000000',
  surface: '#0A0A0A',
  surfaceSecondary: '#111111',
  card: '#111111',

  // Text
  text: '#FFFFFF',
  textPrimary: '#FFFFFF',
  textSecondary: '#BDBDBD',
  textMuted: '#777777',
  textInverse: '#000000',

  // Brand
  primary: PINK,
  primaryDark: '#C93698',
  primaryLight: '#321126',

  // Icons
  icon: PINK,
  iconDark: '#FFFFFF',
  iconMuted: '#777777',

  // Borders
  border: '#2929293a',
  borderLight: '#1A1A1A',
  skeletonBg: '#1A1A1A',

  // Inputs
  inputBackground: '#111111',
  inputText: '#FFFFFF',
  inputPlaceholder: '#777777',

  // Messages
  messageMine: PINK,
  messageMineText: '#FFFFFF',
  messageOther: '#1A1A1A',
  messageOtherText: '#FFFFFF',

  // Status
  success: '#22C55E',
  warning: '#F59E0B',
  danger: '#EF4444',
  info: '#60A5FA',

  // Overlay
  overlay: 'rgba(0,0,0,0.75)',

  // Shadows
  shadow: '#000000',

  // Common
  white: '#FFFFFF',
  black: '#000000',
};

const ThemeContext = createContext(null);

export const ThemeProvider = ({ children }) => {
  const [themeMode, setThemeMode] = useState('light');
  const [loadingTheme, setLoadingTheme] = useState(true);

  useEffect(() => {
    loadTheme();
  }, []);

  const loadTheme = async () => {
    try {
      const savedTheme = await AsyncStorage.getItem(THEME_STORAGE_KEY);

      if (savedTheme === 'dark' || savedTheme === 'light') {
        setThemeMode(savedTheme);
      }
    } catch (error) {
      console.log('Error loading theme:', error);
    } finally {
      setLoadingTheme(false);
    }
  };

  const changeTheme = async (mode) => {
    if (mode !== 'light' && mode !== 'dark') {
      return;
    }

    try {
      setThemeMode(mode);
      await AsyncStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch (error) {
      console.log('Error saving theme:', error);
    }
  };

  const toggleTheme = () => {
    changeTheme(themeMode === 'light' ? 'dark' : 'light');
  };

  const isDark = themeMode === 'dark';
  const isLight = themeMode === 'light';

  const colors = useMemo(() => {
    return isDark ? darkColors : lightColors;
  }, [isDark]);

  const value = useMemo(
    () => ({
      themeMode,
      setThemeMode: changeTheme,
      changeTheme,
      toggleTheme,
      isDark,
      isLight,
      colors,
      loadingTheme,

      // Brand color available everywhere
      pink: PINK,
    }),
    [themeMode, isDark, isLight, colors, loadingTheme]
  );

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);

  if (!context) {
    throw new Error(
      'useTheme must be used inside a ThemeProvider'
    );
  }

  return context;
};

export default ThemeContext;
