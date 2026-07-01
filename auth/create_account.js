import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Dimensions,
  Alert,
  ActivityIndicator,
  StatusBar,
  Modal,
} from 'react-native';

import Icon from 'react-native-vector-icons/MaterialIcons';
import { supabase } from '../confi/supabase';

const { width } = Dimensions.get('window');

const GENDER_OPTIONS = [
  { display: 'Male', value: 'male' },
  { display: 'Female', value: 'female' },
  { display: 'Non-binary', value: 'non-binary' },
  { display: 'Prefer not to say', value: 'prefer_not_to_say' },
];

const USER_ROLE_OPTIONS = [
  { 
    display: '🧑 I need a service', 
    subText: 'Find trusted artisans and professionals near you.', 
    value: 'customer' 
  },
  { 
    display: '👷 I provide services', 
    subText: 'Join Fastme and connect with customers.', 
    value: 'artisan' 
  },
];

const PROFESSION_OPTIONS = [
  { display: '🔌 Electrician', value: 'Electrician' },
  { display: '🚰 Plumber', value: 'Plumber' },
  { display: '🔨 Carpenter', value: 'Carpenter' },
  { display: '🎨 Painter', value: 'Painter' },
  { display: '⚙️ Welder', value: 'Welder' },
  { display: '✂️ Hair Stylist', value: 'Hair Stylist' },
  { display: '💈 Barber', value: 'Barber' },
  { display: '🧵 Tailor', value: 'Tailor' },
  { display: '🔧 Mechanic', value: 'Mechanic' },
  { display: '🧹 Cleaner', value: 'Cleaner' },
  { display: '❄️ AC Technician', value: 'AC Technician' },
  { display: '🏠 POP Installer', value: 'POP Installer' },
  { display: '🧱 Tiler', value: 'Tiler' },
  { display: '📚 Teacher', value: 'Teacher' },
];

export default function SignupScreen({ navigation }) {
  const TOTAL_STEPS = 9;
  const [currentStep, setCurrentStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [customProfession, setCustomProfession] = useState('');
  
  // Custom states for custom Date Picker selections
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [selectedYear, setSelectedYear] = useState('2000');
  const [selectedMonth, setSelectedMonth] = useState('01');
  const [selectedDay, setSelectedDay] = useState('01');

  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    phone: '',
    dob: '', // formatted as YYYY-MM-DD
    password: '',
    gender: '',
    userRole: '', 
    profession: '', 
  });

  useEffect(() => {
    StatusBar.setBarStyle('dark-content');
  }, []);

  const updateField = (key, value) => {
    setFormData(prev => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors(prev => ({ ...prev, [key]: null }));
    }
  };

  // Helper arrays for manual date selector fallback modal
  const years = Array.from({ length: 80 }, (_, i) => String(new Date().getFullYear() - 16 - i));
  const months = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
  const days = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0'));

  const confirmCustomDatePicker = () => {
    const formattedDate = `${selectedYear}-${selectedMonth}-${selectedDay}`;
    updateField('dob', formattedDate);
    setShowDatePicker(false);
  };

  function calculateAge(dateString) {
    if (!dateString) return 0;
    const birthDate = new Date(dateString);
    const today = new Date();
    let age = today.getFullYear() - birthDate.getFullYear();
    const monthDiff = today.getMonth() - birthDate.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
      age--;
    }
    return age;
  }

  function validateEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  async function checkIfExists(field, value) {
    if (!value) return false;
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id')
        .eq(field, value)
        .maybeSingle();
      return !!data && !error;
    } catch (error) {
      console.warn('Check exists error:', error.message);
      return false;
    }
  }

  async function validateCurrentStep() {
    let newErrors = {};

    switch (currentStep) {
      case 1:
        if (!formData.fullName.trim()) {
          newErrors.fullName = 'Full name is required';
        }
        break;

      case 2:
        if (!validateEmail(formData.email)) {
          newErrors.email = 'Enter a valid email';
        }
        if (formData.phone && !/^\+?[\d\s\-\(\)]{8,15}$/.test(formData.phone)) {
          newErrors.phone = 'Invalid phone number';
        }
        if (await checkIfExists('email', formData.email.toLowerCase())) {
          newErrors.email = 'Email already exists';
        }
        if (formData.phone && (await checkIfExists('phone', formData.phone))) {
          newErrors.phone = 'Phone already exists';
        }
        break;

      case 3:
        if (!formData.dob) {
          newErrors.dob = 'Date of birth is required';
        } else if (calculateAge(formData.dob) < 18) {
          newErrors.dob = 'You must be at least 18 years old';
        }
        break;

      case 4:
        if (formData.password.length < 6) {
          newErrors.password = 'Password must be at least 6 characters';
        }
        break;

      case 5:
        if (!formData.gender) {
          newErrors.gender = 'Please select your gender';
        }
        break;

      case 6:
        if (!formData.userRole) {
          newErrors.userRole = 'Please select an option';
        }
        break;

      case 7:
        if (formData.userRole === 'artisan' && !formData.profession && !customProfession.trim()) {
          newErrors.profession = 'Please select or type your profession';
        }
        break;

      default:
        break;
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }

  async function handleNext() {
    const isValid = await validateCurrentStep();
    if (!isValid) return;

    if (currentStep === 6) {
      if (formData.userRole === 'customer') {
        updateField('profession', null); 
        setCustomProfession('');
        setCurrentStep(8);
      } else {
        setCurrentStep(7);
      }
    } else if (currentStep === 7) {
      if (customProfession.trim()) {
        setFormData(prev => ({ ...prev, profession: customProfession.trim() }));
      }
      setCurrentStep(8);
    } else if (currentStep === TOTAL_STEPS - 1) {
      await handleSignup();
    } else {
      setCurrentStep(prev => prev + 1);
    }
  }

  function handleBack() {
    if (currentStep === 8 && formData.userRole === 'customer') {
      setCurrentStep(6); 
    } else if (currentStep > 1) {
      setCurrentStep(prev => prev - 1);
    }
  }

  async function handleSignup() {
    setLoading(true);
    try {
      const finalProfession = customProfession.trim() || formData.profession;

      const { data: authData, error: authError } = await supabase.auth.signUp({
        email: formData.email.trim().toLowerCase(),
        password: formData.password,
        options: {
          emailRedirectTo: undefined,
          shouldCreateUser: true,
          data: {
            full_name: formData.fullName.trim(),
          },
        },
      });

      if (authError) throw authError;
      if (!authData?.user?.id) throw new Error('User account was not created');

      const { error: confirmError } = await supabase.auth.admin.updateUserById(
        authData.user.id,
        { email_confirm: true }
      );
      if (confirmError) console.warn('Auto-confirm skip: ', confirmError.message);

      const profileData = {
        id: authData.user.id,
        full_name: formData.fullName.trim(),
        email: formData.email.trim().toLowerCase(),
        phone: formData.phone?.trim() || null,
        date_of_birth: formData.dob,
        gender: formData.gender,
        user_role: formData.userRole,
        profession: formData.userRole === 'artisan' ? finalProfession : null,
      };

      const { data: existingProfile, error: checkError } = await supabase
        .from('profiles')
        .select('id')
        .eq('id', authData.user.id)
        .maybeSingle();

      if (checkError && checkError.code !== 'PGRST116') throw checkError;

      let profileError;
      if (existingProfile) {
        const { error } = await supabase.from('profiles').update(profileData).eq('id', authData.user.id);
        profileError = error;
      } else {
        const { error } = await supabase.from('profiles').insert(profileData);
        profileError = error;
      }

      if (profileError) throw profileError;

      Alert.alert('Success', 'Account created successfully! Welcome to Fastme.');
      setCurrentStep(TOTAL_STEPS);

      setTimeout(() => {
        navigation?.replace?.('Login');
      }, 2000);
    } catch (error) {
      console.error('SIGNUP ERROR:', error);
      Alert.alert('Signup Failed', error.message || 'An unexpected error occurred.');
      setLoading(false);
    }
  }

  const progress = (currentStep / TOTAL_STEPS) * 100;

  const renderStepIndicators = () => (
    <View style={styles.stepIndicator}>
      {Array.from({ length: TOTAL_STEPS }).map((_, index) => {
        const step = index + 1;
        const active = step === currentStep;
        const completed = step < currentStep;

        if (step === 7 && formData.userRole === 'customer') return null;

        return (
          <View
            key={step}
            style={[
              styles.stepDot,
              active && styles.activeStep,
              completed && styles.completedStep,
            ]}
          >
            <Text style={styles.stepText}>{completed ? '✓' : step}</Text>
          </View>
        );
      })}
    </View>
  );

  const renderStepContent = () => {
    switch (currentStep) {
      case 1:
        return (
          <>
            <Text style={styles.title}>What's your name?</Text>
            <TextInput
              placeholder="Full Name"
              value={formData.fullName}
              onChangeText={text => updateField('fullName', text)}
              style={styles.input}
              placeholderTextColor="#ccc"
            />
            <Text style={styles.hint}>Use your real name</Text>
            {!!errors.fullName && <Text style={styles.error}>{errors.fullName}</Text>}
          </>
        );

      case 2:
        return (
          <>
            <Text style={styles.title}>Contact Information</Text>
            <TextInput
              placeholder="Email Address"
              keyboardType="email-address"
              autoCapitalize="none"
              value={formData.email}
              onChangeText={text => updateField('email', text)}
              style={styles.input}
              placeholderTextColor="#ccc"
            />
            {!!errors.email && <Text style={styles.error}>{errors.email}</Text>}

            <TextInput
              placeholder="Phone Number (optional)"
              keyboardType="phone-pad"
              value={formData.phone}
              onChangeText={text => updateField('phone', text)}
              style={styles.input}
              placeholderTextColor="#ccc"
            />
            <Text style={styles.hint}>Used for customer connection</Text>
            {!!errors.phone && <Text style={styles.error}>{errors.phone}</Text>}
          </>
        );

      case 3:
        return (
          <>
            <Text style={styles.title}>When were you born?</Text>
            <TouchableOpacity 
              style={styles.datePickerTrigger} 
              onPress={() => setShowDatePicker(true)}
            >
              <Text style={[styles.datePickerText, !formData.dob && { color: '#ccc' }]}>
                {formData.dob ? formData.dob : 'Tap to select Date of Birth'}
              </Text>
              <Icon name="calendar-today" size={20} color="#FF1493" />
            </TouchableOpacity>
            
            <Text style={styles.hint}>You must be at least 18 years old to join</Text>
            {!!errors.dob && <Text style={styles.error}>{errors.dob}</Text>}

            {/* Clean Date Picker Modal Layout */}
            <Modal transparent visible={showDatePicker} animationType="fade">
              <View style={styles.modalOverlay}>
                <View style={styles.pickerCard}>
                  <Text style={styles.pickerTitle}>Set Birth Date</Text>
                  
                  <View style={styles.pickerSelectionRow}>
                    {/* Year Selector */}
                    <View style={styles.selectCol}>
                      <Text style={styles.selectLabel}>Year</Text>
                      <ScrollView style={styles.selectScroll}>
                        {years.map(y => (
                          <TouchableOpacity key={y} style={[styles.selectItem, selectedYear === y && styles.selectedItemBg]} onPress={() => setSelectedYear(y)}>
                            <Text style={[styles.selectItemText, selectedYear === y && styles.selectedItemTextActive]}>{y}</Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </View>

                    {/* Month Selector */}
                    <View style={styles.selectCol}>
                      <Text style={styles.selectLabel}>Month</Text>
                      <ScrollView style={styles.selectScroll}>
                        {months.map(m => (
                          <TouchableOpacity key={m} style={[styles.selectItem, selectedMonth === m && styles.selectedItemBg]} onPress={() => setSelectedMonth(m)}>
                            <Text style={[styles.selectItemText, selectedMonth === m && styles.selectedItemTextActive]}>{m}</Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </View>

                    {/* Day Selector */}
                    <View style={styles.selectCol}>
                      <Text style={styles.selectLabel}>Day</Text>
                      <ScrollView style={styles.selectScroll}>
                        {days.map(d => (
                          <TouchableOpacity key={d} style={[styles.selectItem, selectedDay === d && styles.selectedItemBg]} onPress={() => setSelectedDay(d)}>
                            <Text style={[styles.selectItemText, selectedDay === d && styles.selectedItemTextActive]}>{d}</Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </View>
                  </View>

                  <View style={styles.pickerActionRow}>
                    <TouchableOpacity style={styles.pickerCancelBtn} onPress={() => setShowDatePicker(false)}>
                      <Text style={styles.pickerCancelText}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.pickerConfirmBtn} onPress={confirmCustomDatePicker}>
                      <Text style={styles.pickerConfirmText}>Confirm</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </Modal>
          </>
        );

      case 4:
        return (
          <>
            <Text style={styles.title}>Create Password</Text>
            <View style={styles.passwordContainer}>
              <TextInput
                placeholder="Password"
                secureTextEntry={!showPassword}
                value={formData.password}
                onChangeText={text => updateField('password', text)}
                style={styles.input}
                placeholderTextColor="#ccc"
              />
              <TouchableOpacity
                style={styles.eyeIcon}
                onPress={() => setShowPassword(!showPassword)}
              >
                <Icon
                  name={showPassword ? 'visibility' : 'visibility-off'}
                  size={24}
                  color="#777"
                />
              </TouchableOpacity>
            </View>
            <Text style={styles.hint}>Minimum 6 characters</Text>
            {!!errors.password && <Text style={styles.error}>{errors.password}</Text>}
          </>
        );

      case 5:
        return (
          <>
            <Text style={styles.title}>What's your gender?</Text>
            {GENDER_OPTIONS.map(option => (
              <TouchableOpacity
                key={option.value}
                style={[
                  styles.optionButton,
                  formData.gender === option.value && styles.optionButtonSelected,
                ]}
                onPress={() => updateField('gender', option.value)}
              >
                <Text
                  style={[
                    styles.optionText,
                    formData.gender === option.value && styles.optionTextSelected,
                  ]}
                >
                  {option.display}
                </Text>
              </TouchableOpacity>
            ))}
            {!!errors.gender && <Text style={styles.error}>{errors.gender}</Text>}
          </>
        );

      case 6:
        return (
          <>
            <Text style={styles.title}>What brings you here?</Text>
            {USER_ROLE_OPTIONS.map(option => (
              <TouchableOpacity
                key={option.value}
                style={[
                  styles.optionButton,
                  formData.userRole === option.value && styles.optionButtonSelected,
                ]}
                onPress={() => {
                  updateField('userRole', option.value);
                }}
              >
                <Text
                  style={[
                    styles.optionText,
                    formData.userRole === option.value && styles.optionTextSelected,
                    { fontWeight: 'bold', textAlign: 'left' }
                  ]}
                >
                  {option.display}
                </Text>
                <Text style={{ fontSize: 13, color: '#666', marginTop: 4 }}>
                  {option.subText}
                </Text>
              </TouchableOpacity>
            ))}
            {!!errors.userRole && <Text style={styles.error}>{errors.userRole}</Text>}
          </>
        );

      case 7:
        return (
          <>
            <Text style={styles.title}>Select Your Profession</Text>
            <ScrollView style={{ maxHeight: 280 }} nestedScrollEnabled={true}>
              {PROFESSION_OPTIONS.map(option => (
                <TouchableOpacity
                  key={option.value}
                  style={[
                    styles.optionButton,
                    formData.profession === option.value && !customProfession && styles.optionButtonSelected,
                  ]}
                  onPress={() => {
                    setCustomProfession('');
                    updateField('profession', option.value);
                  }}
                >
                  <Text
                    style={[
                      styles.optionText,
                      formData.profession === option.value && !customProfession && styles.optionTextSelected,
                    ]}
                  >
                    {option.display}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Text style={[styles.hint, { marginTop: 15, fontWeight: '600' }]}>Or specify custom trade:</Text>
            <TextInput
              placeholder="e.g. Marketer, Welder Specialist"
              value={customProfession}
              onChangeText={text => {
                setCustomProfession(text);
                if (text.trim() !== '') {
                  updateField('profession', ''); 
                }
              }}
              style={styles.input}
              placeholderTextColor="#ccc"
            />
            {!!errors.profession && <Text style={styles.error}>{errors.profession}</Text>}
          </>
        );

      case 8:
        return (
          <>
            <Text style={styles.title}>Review Your Information</Text>
            <View style={styles.reviewContainer}>
              <Text style={styles.reviewText}>Name: {formData.fullName}</Text>
              <Text style={styles.reviewText}>Email: {formData.email}</Text>
              <Text style={styles.reviewText}>Phone: {formData.phone || 'Not provided'}</Text>
              <Text style={styles.reviewText}>Age: {calculateAge(formData.dob)} ({formData.dob})</Text>
              <Text style={styles.reviewText}>
                Account Type: {formData.userRole === 'artisan' ? '👷 Artisan / Provider' : '🧑 Customer'}
              </Text>
              {formData.userRole === 'artisan' && (
                <Text style={styles.reviewText}>
                  Trade/Profession: {customProfession.trim() || formData.profession || 'Not selected'}
                </Text>
              )}
            </View>
            <Text style={styles.hint}>Press "Create Account" to finish setup</Text>
          </>
        );

      case 9:
        return (
          <View style={styles.successContainer}>
            <Icon name="check-circle" size={80} color="#FF1493" />
            <Text style={styles.successTitle}>Account Created!</Text>
            <Text style={styles.successText}>Your professional profile setup is ready.</Text>
          </View>
        );

      default:
        return null;
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.logoContainer}>
        <Text style={styles.logoText}>Fastme</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.header}>Create Account</Text>
        <Text style={styles.subtitle}>Join Fastme Network</Text>

        <View style={styles.progressBar}>
          <View style={[styles.progressFill, { width: `${progress}%` }]} />
        </View>
        <Text style={styles.progressText}>Step {currentStep} of {TOTAL_STEPS}</Text>

        {renderStepIndicators()}
        {renderStepContent()}

        <View style={styles.buttonRow}>
          {currentStep > 1 && currentStep < 9 && (
            <TouchableOpacity style={styles.backBtn} onPress={handleBack}>
              <Text style={styles.backText}>Back</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.nextBtn, loading && styles.disabledBtn]}
            onPress={handleNext}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.nextText}>
                {currentStep === TOTAL_STEPS - 1 ? 'Create Account' : 'Next'}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          onPress={() => navigation.navigate('Login')}
          style={{ marginTop: 20, alignItems: 'center' }}
        >
          <Text style={{ color: '#FF1493', fontSize: 16, fontWeight: '600' }}>
            Already have an account? Sign In
          </Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, backgroundColor: '#f5f5f5', paddingTop: 10, paddingHorizontal: 20, paddingBottom: 20 },
  logoContainer: { paddingVertical: 20, paddingHorizontal: 20, marginTop: 10, marginBottom: 20, alignItems: 'center' },
  logoText: { fontSize: 32, fontWeight: 'bold', color: '#FF1493', letterSpacing: 1 },
  card: { backgroundColor: '#fff', borderRadius: 20, padding: 24, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.1, shadowRadius: 10, elevation: 5 },
  header: { fontSize: 28, fontWeight: 'bold', textAlign: 'center', marginBottom: 8, color: '#FF1493' },
  subtitle: { fontSize: 16, color: '#666', textAlign: 'center', marginBottom: 20 },
  progressBar: { height: 6, backgroundColor: '#eee', borderRadius: 3, marginVertical: 15, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: '#FF1493' },
  progressText: { textAlign: 'center', color: '#666', marginBottom: 15 },
  stepIndicator: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 30 },
  stepDot: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#eee', alignItems: 'center', justifyContent: 'center' },
  activeStep: { backgroundColor: '#FF1493' },
  completedStep: { backgroundColor: '#FF69B4' },
  stepText: { color: '#fff', fontWeight: 'bold' },
  title: { fontSize: 22, fontWeight: '600', marginBottom: 20, textAlign: 'center', color: '#333' },
  input: { borderWidth: 1, borderColor: '#FFB6D9', borderRadius: 12, padding: 14, fontSize: 16, marginBottom: 12, color: '#333' },
  passwordContainer: { position: 'relative' },
  eyeIcon: { position: 'absolute', right: 15, top: 14 },
  hint: { fontSize: 13, color: '#888', marginBottom: 15 },
  error: { color: '#e74c3c', fontSize: 14, marginBottom: 10 },
  optionButton: { padding: 15, borderWidth: 1, borderColor: '#FFB6D9', borderRadius: 12, marginBottom: 10 },
  optionButtonSelected: { borderColor: '#FF1493', backgroundColor: '#FFE4F0' },
  optionText: { fontSize: 16, textAlign: 'center', color: '#333' },
  optionTextSelected: { color: '#FF1493', fontWeight: '600' },
  datePickerTrigger: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1, borderColor: '#FFB6D9', borderRadius: 12, padding: 14, marginBottom: 12, backgroundColor: '#fff' },
  datePickerText: { fontSize: 16, color: '#333' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center' },
  pickerCard: { width: width * 0.85, backgroundColor: '#fff', borderRadius: 20, padding: 20, alignItems: 'center' },
  pickerTitle: { fontSize: 18, fontWeight: 'bold', color: '#FF1493', marginBottom: 15 },
  pickerSelectionRow: { flexDirection: 'row', justifyContent: 'space-between', width: '100%', height: 180 },
  selectCol: { flex: 1, alignItems: 'center' },
  selectLabel: { fontSize: 12, fontWeight: 'bold', color: '#777', marginBottom: 5 },
  selectScroll: { width: '90%', borderWidth: 1, borderColor: '#eee', borderRadius: 8 },
  selectItem: { paddingVertical: 10, alignItems: 'center' },
  selectedItemBg: { backgroundColor: '#FFE4F0' },
  selectItemText: { fontSize: 14, color: '#333' },
  selectedItemTextActive: { color: '#FF1493', fontWeight: 'bold' },
  pickerActionRow: { flexDirection: 'row', justifyContent: 'flex-end', width: '100%', marginTop: 20 },
  pickerCancelBtn: { padding: 10, marginRight: 10 },
  pickerCancelText: { color: '#777', fontSize: 16 },
  pickerConfirmBtn: { backgroundColor: '#FF1493', paddingHorizontal: 15, paddingVertical: 10, borderRadius: 8 },
  pickerConfirmText: { color: '#fff', fontSize: 16, fontWeight: 'bold' },
  reviewContainer: { backgroundColor: '#FFF0F5', padding: 15, borderRadius: 12, marginVertical: 15, borderLeftWidth: 4, borderLeftColor: '#FF1493' },
  reviewText: { fontSize: 16, marginVertical: 4, color: '#333' },
  successContainer: { alignItems: 'center', paddingVertical: 40 },
  successTitle: { fontSize: 24, fontWeight: 'bold', marginTop: 20, color: '#FF1493' },
  successText: { fontSize: 16, color: '#666', textAlign: 'center', marginTop: 10 },
  buttonRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 30 },
  backBtn: { paddingVertical: 14, paddingHorizontal: 30, borderRadius: 12, borderWidth: 1, borderColor: '#FFB6D9' },
  backText: { color: '#FF1493', fontSize: 16, fontWeight: '600' },
  nextBtn: { backgroundColor: '#FF1493', paddingVertical: 14, paddingHorizontal: 40, borderRadius: 12, flex: 1, alignItems: 'center', marginLeft: 12 },
  nextText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  disabledBtn: { opacity: 0.7 }
});