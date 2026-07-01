import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
} from 'react-native';

export default function PaymentScreen() {
  const [paid, setPaid] = useState(false);

  const handlePayment = () => {
    setPaid(true);
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>Payment Details</Text>

        <View style={styles.row}>
          <Text style={styles.label}>Account Number</Text>
          <Text style={styles.value}>9839888838</Text>
        </View>

        <View style={styles.row}>
          <Text style={styles.label}>Account Name</Text>
          <Text style={styles.value}>SCUML</Text>
        </View>

        <View style={styles.row}>
          <Text style={styles.label}>Bank</Text>
          <Text style={styles.value}>UBA</Text>
        </View>

        <View style={styles.row}>
          <Text style={styles.label}>Amount</Text>
          <Text style={styles.amount}>₦189,023</Text>
        </View>

        {!paid ? (
          <TouchableOpacity
            style={styles.button}
            onPress={handlePayment}
          >
            <Text style={styles.buttonText}>Transfer Payment</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.successBox}>
            <Text style={styles.successText}>
              Payment Received ✅
            </Text>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f2f4f7',
    justifyContent: 'center',
    padding: 20,
  },

  card: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 20,
    elevation: 5,
  },

  title: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 25,
    textAlign: 'center',
    color: '#111',
  },

  row: {
    marginBottom: 18,
  },

  label: {
    fontSize: 14,
    color: '#666',
    marginBottom: 5,
  },

  value: {
    fontSize: 18,
    fontWeight: '600',
    color: '#111',
  },

  amount: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#008751',
  },

  button: {
    backgroundColor: '#008751',
    paddingVertical: 16,
    borderRadius: 12,
    marginTop: 20,
    alignItems: 'center',
  },

  buttonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },

  successBox: {
    backgroundColor: '#e7f8ee',
    padding: 18,
    borderRadius: 12,
    marginTop: 20,
    alignItems: 'center',
  },

  successText: {
    color: '#008751',
    fontSize: 18,
    fontWeight: 'bold',
  },
});