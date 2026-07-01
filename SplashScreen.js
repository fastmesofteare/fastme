import React, { useEffect } from 'react';
import { View, Image, Text, StyleSheet } from 'react-native';

export default function SplashScreen({ navigation }) {
  useEffect(() => {
    const timer = setTimeout(() => {
      navigation.replace('Signup');
    }, 3000);

    return () => clearTimeout(timer);
  }, []);

  return (
    <View style={styles.container}>
      <Image
        source={require('./assets/logo.jpg')}
        style={styles.logo}
      />
      <Text style={styles.title}>FASTME</Text>
      <Text style={styles.subtitle}>Connect • Discover • Grow</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center'
  },
  logo: {
    width: 120,
    height: 120,
    resizeMode: 'contain'
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    marginTop: 20
  },
  subtitle: {
    fontSize: 16,
    marginTop: 10
  }
});