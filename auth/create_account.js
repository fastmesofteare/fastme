import React, { useState, useEffect, useRef } from 'react';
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
  Linking,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';

import Icon from 'react-native-vector-icons/MaterialIcons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../confi/supabase';

// External URLs
const PRIVACY_URL = 'https://fastme.online/policy.html';
const TERMS_URL = 'https://fastme.online/terms.html';

// OTP endpoints
const OTP_SEND_URL =
  'https://bwugvwbkuynncfdgwqyg.supabase.co/functions/v1/resend-email';
const OTP_VERIFY_URL =
  'https://bwugvwbkuynncfdgwqyg.supabase.co/functions/v1/bright-api';

// Cache / helper constants
const EXISTS_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes — longer cache life means fewer repeat network round-trips
const EXISTS_CACHE_PREFIX = 'exists_cache_';
const DRAFT_CACHE_KEY = 'create_account_draft';
const DRAFT_SAVE_DEBOUNCE_MS = 400;

const { width } = Dimensions.get('window');

const GENDER_OPTIONS = [
  { display: 'Male', value: 'male' },
  { display: 'Female', value: 'female' },
  { display: 'Non-binary', value: 'non-binary' },
  { display: 'Prefer not to say', value: 'prefer_not_to_say' },
];

const PROFESSION_OPTIONS = [
  // 🏠 HOME & CONSTRUCTION
  { display: '🔌 Electrician', value: 'Electrician', icon: 'electrical-services' },
  { display: '🚰 Plumber', value: 'Plumber', icon: 'plumbing' },
  { display: '🔨 Carpenter', value: 'Carpenter', icon: 'carpenter' },
  { display: '🎨 Painter', value: 'Painter', icon: 'format-paint' },
  { display: '⚙️ Welder', value: 'Welder', icon: 'auto-fix-high' },
  { display: '🧱 Mason', value: 'Mason', icon: 'construction' },
  { display: '🏗️ Construction Worker', value: 'Construction Worker', icon: 'construction' },
  { display: '🏠 Roofer', value: 'Roofer', icon: 'roofing' },
  { display: '🏠 POP Installer', value: 'POP Installer', icon: 'roofing' },
  { display: '🧱 Tiler', value: 'Tiler', icon: 'dashboard-customize' },
  { display: '🪟 Glass Installer', value: 'Glass Installer', icon: 'window' },
  { display: '🚪 Door Installer', value: 'Door Installer', icon: 'door-front' },
  { display: '❄️ AC Technician', value: 'AC Technician', icon: 'ac-unit' },
  { display: '🔥 HVAC Technician', value: 'HVAC Technician', icon: 'thermostat' },
  { display: '🔧 Appliance Repair Technician', value: 'Appliance Repair Technician', icon: 'build' },
  { display: '🪑 Furniture Maker', value: 'Furniture Maker', icon: 'chair' },
  { display: '🛋️ Upholsterer', value: 'Upholsterer', icon: 'chair' },
  { display: '🌳 Landscaper', value: 'Landscaper', icon: 'park' },
  { display: '🌱 Gardener', value: 'Gardener', icon: 'local-florist' },
  { display: '🐜 Pest Control Specialist', value: 'Pest Control Specialist', icon: 'bug-report' },
  { display: '🧹 Cleaner', value: 'Cleaner', icon: 'cleaning-services' },
  { display: '🧼 Housekeeper', value: 'Housekeeper', icon: 'cleaning-services' },
  { display: '🪜 Handyman', value: 'Handyman', icon: 'handyman' },

  // 💇 BEAUTY & PERSONAL CARE
  { display: '💈 Barber', value: 'Barber', icon: 'content-cut' },
  { display: '✂️ Hair Stylist', value: 'Hair Stylist', icon: 'content-cut' },
  { display: '💅 Nail Technician', value: 'Nail Technician', icon: 'spa' },
  { display: '💄 Makeup Artist', value: 'Makeup Artist', icon: 'face' },
  { display: '🧖 Esthetician', value: 'Esthetician', icon: 'spa' },
  { display: '💆 Massage Therapist', value: 'Massage Therapist', icon: 'spa' },
  { display: '🧴 Beauty Therapist', value: 'Beauty Therapist', icon: 'face' },
  { display: '🧵 Tailor', value: 'Tailor', icon: 'checkroom' },
  { display: '👗 Fashion Designer', value: 'Fashion Designer', icon: 'checkroom' },
  { display: '👔 Dry Cleaner', value: 'Dry Cleaner', icon: 'local-laundry-service' },
  { display: '👞 Shoe Repairer', value: 'Shoe Repairer', icon: 'checkroom' },

  // 🚗 AUTOMOTIVE & TRANSPORT
  { display: '🔧 Mechanic', value: 'Mechanic', icon: 'engineering' },
  { display: '🚗 Auto Electrician', value: 'Auto Electrician', icon: 'electric-car' },
  { display: '🚙 Auto Body Repairer', value: 'Auto Body Repairer', icon: 'directions-car' },
  { display: '🎨 Car Painter', value: 'Car Painter', icon: 'format-paint' },
  { display: '🛞 Tire Technician', value: 'Tire Technician', icon: 'tire-repair' },
  { display: '🚿 Car Washer', value: 'Car Washer', icon: 'local-car-wash' },
  { display: '🚘 Car Detailer', value: 'Car Detailer', icon: 'directions-car' },
  { display: '🚕 Taxi Driver', value: 'Taxi Driver', icon: 'local-taxi' },
  { display: '🚗 Private Driver', value: 'Private Driver', icon: 'drive-eta' },
  { display: '🏍️ Motorcycle Courier', value: 'Motorcycle Courier', icon: 'two-wheeler' },
  { display: '🚚 Truck Driver', value: 'Truck Driver', icon: 'local-shipping' },
  { display: '📦 Delivery Driver', value: 'Delivery Driver', icon: 'delivery-dining' },
  { display: '🚛 Logistics Specialist', value: 'Logistics Specialist', icon: 'local-shipping' },

  // 💻 TECHNOLOGY
  { display: '👨‍💻 Software Developer', value: 'Software Developer', icon: 'computer' },
  { display: '💻 IT Support', value: 'IT Support', icon: 'computer' },
  { display: '🌐 Web Developer', value: 'Web Developer', icon: 'language' },
  { display: '📱 Mobile App Developer', value: 'Mobile App Developer', icon: 'phone-android' },
  { display: '🎨 UI/UX Designer', value: 'UI/UX Designer', icon: 'design-services' },
  { display: '🖌️ Graphic Designer', value: 'Graphic Designer', icon: 'brush' },
  { display: '📊 Data Analyst', value: 'Data Analyst', icon: 'analytics' },
  { display: '🤖 AI Specialist', value: 'AI Specialist', icon: 'smart-toy' },
  { display: '🔐 Cybersecurity Specialist', value: 'Cybersecurity Specialist', icon: 'security' },
  { display: '☁️ Cloud Engineer', value: 'Cloud Engineer', icon: 'cloud' },
  { display: '🗄️ Database Administrator', value: 'Database Administrator', icon: 'storage' },
  { display: '🖥️ Computer Technician', value: 'Computer Technician', icon: 'computer' },
  { display: '📡 Network Technician', value: 'Network Technician', icon: 'router' },

  // 🎨 CREATIVE & MEDIA
  { display: '📸 Photographer', value: 'Photographer', icon: 'camera-alt' },
  { display: '🎥 Videographer', value: 'Videographer', icon: 'videocam' },
  { display: '🎬 Video Editor', value: 'Video Editor', icon: 'movie' },
  { display: '🎶 Musician', value: 'Musician', icon: 'music-note' },
  { display: '🎤 Singer', value: 'Singer', icon: 'mic' },
  { display: '🎧 DJ', value: 'DJ', icon: 'headphones' },
  { display: '🎭 Actor', value: 'Actor', icon: 'theater-comedy' },
  { display: '✍️ Content Writer', value: 'Content Writer', icon: 'edit' },
  { display: '📰 Journalist', value: 'Journalist', icon: 'article' },
  { display: '📢 Social Media Manager', value: 'Social Media Manager', icon: 'share' },
  { display: '📣 Marketing Specialist', value: 'Marketing Specialist', icon: 'campaign' },
  { display: '🎙️ Voice Artist', value: 'Voice Artist', icon: 'record-voice-over' },

  // 🍳 FOOD & HOSPITALITY
  { display: '🧑‍🍳 Chef', value: 'Chef', icon: 'restaurant' },
  { display: '👨‍🍳 Cook', value: 'Cook', icon: 'restaurant' },
  { display: '🍰 Baker', value: 'Baker', icon: 'cake' },
  { display: '🎂 Cake Decorator', value: 'Cake Decorator', icon: 'cake' },
  { display: '🍽️ Caterer', value: 'Caterer', icon: 'restaurant' },
  { display: '☕ Barista', value: 'Barista', icon: 'coffee' },
  { display: '🍹 Bartender', value: 'Bartender', icon: 'local-bar' },
  { display: '🧑‍🍽️ Waiter/Waitress', value: 'Waiter/Waitress', icon: 'room-service' },
  { display: '🏨 Hotel Staff', value: 'Hotel Staff', icon: 'hotel' },

  // 🩺 HEALTHCARE
  { display: '👨‍⚕️ Doctor', value: 'Doctor', icon: 'medical-services' },
  { display: '👩‍⚕️ Nurse', value: 'Nurse', icon: 'local-hospital' },
  { display: '💊 Pharmacist', value: 'Pharmacist', icon: 'local-pharmacy' },
  { display: '🦷 Dentist', value: 'Dentist', icon: 'medical-services' },
  { display: '👓 Optometrist', value: 'Optometrist', icon: 'visibility' },
  { display: '🦴 Physiotherapist', value: 'Physiotherapist', icon: 'accessibility' },
  { display: '🧠 Psychologist', value: 'Psychologist', icon: 'psychology' },
  { display: '🧪 Laboratory Technician', value: 'Laboratory Technician', icon: 'science' },
  { display: '🚑 Paramedic', value: 'Paramedic', icon: 'emergency' },
  { display: '🧑‍⚕️ Caregiver', value: 'Caregiver', icon: 'volunteer-activism' },
  { display: '🏥 Medical Assistant', value: 'Medical Assistant', icon: 'medical-services' },

  // 📚 EDUCATION
  { display: '📚 Teacher', value: 'Teacher', icon: 'school' },
  { display: '🎓 Tutor', value: 'Tutor', icon: 'school' },
  { display: '🧑‍🏫 Lecturer', value: 'Lecturer', icon: 'school' },
  { display: '📖 Academic Coach', value: 'Academic Coach', icon: 'menu-book' },
  { display: '🗣️ Language Teacher', value: 'Language Teacher', icon: 'translate' },
  { display: '🎼 Music Teacher', value: 'Music Teacher', icon: 'music-note' },
  { display: '💻 Computer Instructor', value: 'Computer Instructor', icon: 'computer' },

  // 💼 BUSINESS & FINANCE
  { display: '👔 Business Consultant', value: 'Business Consultant', icon: 'business-center' },
  { display: '📊 Accountant', value: 'Accountant', icon: 'calculate' },
  { display: '💰 Financial Advisor', value: 'Financial Advisor', icon: 'account-balance' },
  { display: '🏦 Banker', value: 'Banker', icon: 'account-balance' },
  { display: '📈 Investment Advisor', value: 'Investment Advisor', icon: 'trending-up' },
  { display: '📋 Project Manager', value: 'Project Manager', icon: 'assignment' },
  { display: '👥 Human Resources Specialist', value: 'Human Resources Specialist', icon: 'groups' },
  { display: '💼 Business Analyst', value: 'Business Analyst', icon: 'analytics' },
  { display: '🧾 Tax Consultant', value: 'Tax Consultant', icon: 'receipt-long' },
  { display: '⚖️ Lawyer', value: 'Lawyer', icon: 'gavel' },
  { display: '📑 Legal Consultant', value: 'Legal Consultant', icon: 'description' },

  // 🏡 REAL ESTATE
  { display: '🏠 Real Estate Agent', value: 'Real Estate Agent', icon: 'real-estate-agent' },
  { display: '🏢 Property Manager', value: 'Property Manager', icon: 'business' },
  { display: '📐 Architect', value: 'Architect', icon: 'architecture' },
  { display: '📏 Quantity Surveyor', value: 'Quantity Surveyor', icon: 'straighten' },
  { display: '🏗️ Civil Engineer', value: 'Civil Engineer', icon: 'engineering' },
  { display: '⚡ Electrical Engineer', value: 'Electrical Engineer', icon: 'electrical-services' },
  { display: '🔧 Mechanical Engineer', value: 'Mechanical Engineer', icon: 'engineering' },

  // 🛍️ SALES & RETAIL
  { display: '🛒 Sales Representative', value: 'Sales Representative', icon: 'sell' },
  { display: '🏪 Shopkeeper', value: 'Shopkeeper', icon: 'store' },
  { display: '🛍️ Retail Specialist', value: 'Retail Specialist', icon: 'shopping-bag' },
  { display: '📦 E-commerce Specialist', value: 'E-commerce Specialist', icon: 'shopping-cart' },
  { display: '📞 Customer Service Agent', value: 'Customer Service Agent', icon: 'support-agent' },
  { display: '☎️ Call Center Agent', value: 'Call Center Agent', icon: 'call' },

  // 🛡️ SECURITY
  { display: '🛡️ Security Guard', value: 'Security Guard', icon: 'security' },
  { display: '🔐 Security Consultant', value: 'Security Consultant', icon: 'lock' },
  { display: '🚨 Event Security', value: 'Event Security', icon: 'local-police' },
  { display: '🕵️ Private Investigator', value: 'Private Investigator', icon: 'person-search' },

  // 📸 EVENTS
  { display: '🎉 Event Planner', value: 'Event Planner', icon: 'event' },
  { display: '💐 Florist', value: 'Florist', icon: 'local-florist' },
  { display: '🎈 Event Decorator', value: 'Event Decorator', icon: 'celebration' },
  { display: '💍 Wedding Planner', value: 'Wedding Planner', icon: 'favorite' },
  { display: '🎤 Event Host', value: 'Event Host', icon: 'mic' },
  { display: '🎧 Event DJ', value: 'Event DJ', icon: 'headphones' },

  // 🐕 ANIMAL SERVICES
  { display: '🐕 Dog Walker', value: 'Dog Walker', icon: 'pets' },
  { display: '🐶 Pet Groomer', value: 'Pet Groomer', icon: 'pets' },
  { display: '🐾 Pet Sitter', value: 'Pet Sitter', icon: 'pets' },
  { display: '🩺 Veterinarian', value: 'Veterinarian', icon: 'pets' },

  // 🌾 AGRICULTURE
  { display: '🌾 Farmer', value: 'Farmer', icon: 'agriculture' },
  { display: '🚜 Farm Worker', value: 'Farm Worker', icon: 'agriculture' },
  { display: '🌱 Agricultural Consultant', value: 'Agricultural Consultant', icon: 'eco' },
  { display: '🐄 Livestock Farmer', value: 'Livestock Farmer', icon: 'pets' },
  { display: '🐟 Fish Farmer', value: 'Fish Farmer', icon: 'water' },

  // 🧑‍💼 PROFESSIONAL SERVICES
  { display: '🧑‍💼 Virtual Assistant', value: 'Virtual Assistant', icon: 'support-agent' },
  { display: '🌐 Translator', value: 'Translator', icon: 'translate' },
  { display: '📝 Proofreader', value: 'Proofreader', icon: 'spellcheck' },
  { display: '📄 Resume Writer', value: 'Resume Writer', icon: 'description' },
  { display: '🔍 Researcher', value: 'Researcher', icon: 'search' },
  { display: '🧑‍💼 Recruiter', value: 'Recruiter', icon: 'person-search' },
  { display: '📞 Telemarketer', value: 'Telemarketer', icon: 'phone' },
  { display: '📦 Warehouse Worker', value: 'Warehouse Worker', icon: 'warehouse' },

  // 🔧 OTHER POPULAR SERVICES
  { display: '🔑 Locksmith', value: 'Locksmith', icon: 'vpn-key' },
  { display: '📺 TV Installer', value: 'TV Installer', icon: 'tv' },
  { display: '📡 Satellite Installer', value: 'Satellite Installer', icon: 'satellite-alt' },
  { display: '📷 CCTV Installer', value: 'CCTV Installer', icon: 'videocam' },
  { display: '🔋 Solar Installer', value: 'Solar Installer', icon: 'solar-power' },
  { display: '⚡ Generator Technician', value: 'Generator Technician', icon: 'power' },
  { display: '🪛 Appliance Technician', value: 'Appliance Technician', icon: 'build' },
  { display: '🧰 General Technician', value: 'General Technician', icon: 'build' },
  { display: '📦 Mover', value: 'Mover', icon: 'local-shipping' },
  { display: '🧺 Laundry Specialist', value: 'Laundry Specialist', icon: 'local-laundry-service' },
  { display: '🪡 Embroidery Specialist', value: 'Embroidery Specialist', icon: 'checkroom' },
  { display: '🖨️ Printing Specialist', value: 'Printing Specialist', icon: 'print' },
  { display: '📱 Phone Repair Technician', value: 'Phone Repair Technician', icon: 'phone-iphone' },
  { display: '💻 Laptop Repair Technician', value: 'Laptop Repair Technician', icon: 'laptop' },
  { display: '⌚ Watch Repairer', value: 'Watch Repairer', icon: 'watch' },
  { display: '💍 Jeweler', value: 'Jeweler', icon: 'diamond' },
  { display: '🔑 Key Cutter', value: 'Key Cutter', icon: 'vpn-key' },
];

export default function SignupScreen({ navigation }) {
  // location step removed -> 9 total
  const TOTAL_STEPS = 9;

  const [currentStep, setCurrentStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [customProfession, setCustomProfession] = useState('');
  const [professionSearch, setProfessionSearch] = useState('');

  const [showDatePicker, setShowDatePicker] = useState(false);
  const [selectedYear, setSelectedYear] = useState('2000');
  const [selectedMonth, setSelectedMonth] = useState('01');
  const [selectedDay, setSelectedDay] = useState('01');

  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const otpRefs = useRef([]);

  // kept for compatibility/future use
  const [createdUserId, setCreatedUserId] = useState(null);

  const existsCacheRef = useRef({});
  const draftSaveTimeoutRef = useRef(null);
  const draftLoadedRef = useRef(false);

  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    phone: '',
    dob: '',
    password: '',
    gender: '',
    isProvider: null,
    profession: '',
  });

  useEffect(() => {
    StatusBar.setBarStyle('dark-content');
  }, []);

  // Restore cached draft from local storage so returning users skip re-typing
  // everything — this makes the form feel instant on reopen.
  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(DRAFT_CACHE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed?.formData) {
            // Never restore a cached password for security reasons.
            setFormData((prev) => ({ ...prev, ...parsed.formData, password: '' }));
          }
          if (parsed?.customProfession) setCustomProfession(parsed.customProfession);
          if (parsed?.currentStep) setCurrentStep(parsed.currentStep);
        }
      } catch {
        // Cache miss/corruption is non-fatal — just start fresh.
      } finally {
        draftLoadedRef.current = true;
      }
    })();
  }, []);

  // Debounced local cache write — batches rapid keystrokes into a single
  // AsyncStorage write instead of one per character, keeping typing snappy.
  useEffect(() => {
    if (!draftLoadedRef.current) return;
    if (draftSaveTimeoutRef.current) clearTimeout(draftSaveTimeoutRef.current);
    draftSaveTimeoutRef.current = setTimeout(() => {
      const { password, ...safeFormData } = formData;
      AsyncStorage.setItem(
        DRAFT_CACHE_KEY,
        JSON.stringify({ formData: safeFormData, customProfession, currentStep })
      ).catch(() => {});
    }, DRAFT_SAVE_DEBOUNCE_MS);
    return () => clearTimeout(draftSaveTimeoutRef.current);
  }, [formData, customProfession, currentStep]);

  const updateField = (key, value) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => ({ ...prev, [key]: null }));
    }
  };

  const years = Array.from(
    { length: 100 },
    (_, i) => String(new Date().getFullYear() - i)
  );

  const months = Array.from(
    { length: 12 },
    (_, i) => String(i + 1).padStart(2, '0')
  );

  const days = Array.from(
    { length: 31 },
    (_, i) => String(i + 1).padStart(2, '0')
  );

  async function sendOTP() {
    try {
      setSendingOtp(true);

      const response = await fetch(OTP_SEND_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: formData.email.trim().toLowerCase() }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || 'Failed to send OTP');
      }

      setOtpSent(true);
      setOtp(['', '', '', '', '', '']);
      setResendCooldown(60);

      Alert.alert(
        'OTP Sent',
        `A 6-digit verification code has been sent to ${formData.email.trim().toLowerCase()}.`
      );
    } catch (e) {
      Alert.alert('Error', e.message || 'Failed to send OTP');
    } finally {
      setSendingOtp(false);
    }
  }
async function verifyOTP(otpCode = null) {
  const enteredOTP = otpCode || otp.join('');

  if (enteredOTP.length !== 6) {
    return;
  }

  setVerifyingOtp(true);

  try {
    const response = await fetch(OTP_VERIFY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: formData.email.trim().toLowerCase(),
        code: enteredOTP,
      }),
    });

    const result = await response.json();

    if (response.ok && result.success) {
      setOtpVerified(true);

      // Automatically continue with account creation
      await handleSignup({ silent: true });

    } else {
      Alert.alert(
        'Invalid OTP',
        result.error || 'Please check the code and try again'
      );

      setOtp(['', '', '', '', '', '']);
      otpRefs.current[0]?.focus();
    }
  } catch (error) {
    Alert.alert(
      'Error',
      'Verification failed: ' + (error.message || String(error))
    );
  } finally {
    setVerifyingOtp(false);
  }
}

const handleOtpChange = (text, index) => {
  if (typeof text !== 'string') return;

  // Handle paste / autofill
  if (text.length > 1) {
    const digits = text.replace(/\D/g, '').split('');
    const newOtp = [...otp];

    for (
      let i = 0;
      i < digits.length && index + i < 6;
      i++
    ) {
      newOtp[index + i] = digits[i];
    }

    setOtp(newOtp);

    if (newOtp.every((digit) => digit !== '')) {
      const completeOTP = newOtp.join('');

      setTimeout(() => {
        verifyOTP(completeOTP);
      }, 100);
    } else {
      const nextEmptyIndex = newOtp.findIndex(
        (digit, i) => i >= index && digit === ''
      );

      if (nextEmptyIndex !== -1) {
        otpRefs.current[nextEmptyIndex]?.focus();
      }
    }

    return;
  }

  // Normal single digit entry
  const sanitized = text.replace(/\D/g, '');

  const newOtp = [...otp];
  newOtp[index] = sanitized;

  setOtp(newOtp);

  // Move to next box
  if (sanitized && index < 5) {
    otpRefs.current[index + 1]?.focus();
  }

  // SIXTH DIGIT ENTERED → VERIFY IMMEDIATELY
  if (
    index === 5 &&
    sanitized &&
    newOtp.every((digit) => digit !== '')
  ) {
    const completeOTP = newOtp.join('');

    setTimeout(() => {
      verifyOTP(completeOTP);
    }, 100);
  }
};

  useEffect(() => {
    let timer;
    if (resendCooldown > 0) {
      timer = setTimeout(() => setResendCooldown((prev) => prev - 1), 1000);
    }
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const handleResendOtp = async () => {
    if (resendCooldown > 0) return;
    await sendOTP();
  };

  function getCacheKey(field, value) {
    return `${EXISTS_CACHE_PREFIX}${field}_${value}`;
  }

  async function getCachedExists(field, value) {
    const key = getCacheKey(field, value);
    const inMemory = existsCacheRef.current[key];
    if (inMemory && Date.now() - inMemory.timestamp < EXISTS_CACHE_TTL_MS) {
      return inMemory.exists;
    }

    try {
      const stored = await AsyncStorage.getItem(key);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Date.now() - parsed.timestamp < EXISTS_CACHE_TTL_MS) {
          existsCacheRef.current[key] = parsed;
          return parsed.exists;
        }
      }
    } catch {}

    return null;
  }

  async function setCachedExists(field, value, exists) {
    const key = getCacheKey(field, value);
    const entry = { exists, timestamp: Date.now() };
    existsCacheRef.current[key] = entry;
    try {
      await AsyncStorage.setItem(key, JSON.stringify(entry));
    } catch {}
  }

  async function checkIfExists(field, value) {
    if (!value) return false;

    const cached = await getCachedExists(field, value);
    if (cached !== null) return cached;

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id')
        .eq(field, value)
        .maybeSingle();

      const exists = !!data && !error;
      await setCachedExists(field, value, exists);
      return exists;
    } catch {
      return false;
    }
  }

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

  function sanitizePhone(value) {
    if (typeof value !== 'string') return '';
    return value.replace(/\D/g, '');
  }

  async function validateCurrentStep() {
    const newErrors = {};

    switch (currentStep) {
      case 1:
        if (!formData.fullName.trim()) newErrors.fullName = 'Full name is required';
        break;

      case 2: {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
          newErrors.email = 'Enter a valid email';
        }
        const sanitizedPhone = sanitizePhone(formData.phone);
        if (!sanitizedPhone) {
          newErrors.phone = 'Phone number is required';
        }

        if (await checkIfExists('email', formData.email.toLowerCase())) {
          newErrors.email = 'Email already exists';
        }
        if (!newErrors.phone && (await checkIfExists('phone', sanitizedPhone))) {
          newErrors.phone = 'This phone number is already in use';
        }
        break;
      }

      case 3:
        if (!formData.dob) newErrors.dob = 'Date of birth is required';
        break;

      case 4:
        if (formData.password.length < 6) newErrors.password = 'Password must be at least 6 characters';
        break;

      case 5:
        if (!formData.gender) newErrors.gender = 'Please select your gender';
        break;

      case 6:
        if (typeof formData.isProvider !== 'boolean') newErrors.isProvider = 'Please choose an option';
        break;

      case 7:
        if (formData.isProvider === true && !formData.profession && !customProfession.trim()) {
          newErrors.profession = 'Please select or type your profession';
        }
        break;

      case 8:
        if (!otpVerified) newErrors.otp = 'Please verify your email';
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
      if (formData.isProvider === false) {
        updateField('profession', null);
        setCustomProfession('');
        setCurrentStep(8); // skip profession for customers
      } else {
        setCurrentStep(7);
      }
      return;
    }

    if (currentStep === 7) {
      if (customProfession.trim()) {
        setFormData((prev) => ({ ...prev, profession: customProfession.trim() }));
      }
      setCurrentStep(8);
      return;
    }

    if (currentStep === 8) {
      if (!otpVerified) {
        Alert.alert('Verify Email', 'Please verify your email first.');
        return;
      }
      await handleSignup();
      return;
    }

    if (currentStep < TOTAL_STEPS) {
      setCurrentStep((prev) => prev + 1);
    }
  }

  function handleBack() {
    if (currentStep === 8 && formData.isProvider === false) {
      setCurrentStep(6);
    } else if (currentStep > 1) {
      setCurrentStep((prev) => prev - 1);
    }
  }

  function safeNavigateToLogin() {
    try {
      navigation.navigate('Login');
    } catch {
      Alert.alert('Sign in', 'Please go back to the login screen.');
    }
  }

  // Same idea as safeNavigateToLogin, but for landing on Home after a
  // successful signup.
  //
  // IMPORTANT: this app almost certainly swaps between an Auth stack
  // (where this screen lives) and the main <Navbar/> tab navigator (where
  // the 'Home' tab lives) via conditional rendering in the root app
  // component, based on whether supabase has a session — the same
  // pattern Navbar.js itself uses internally for unread-count tracking.
  // CreateAccount and Navbar are sibling trees, not parent/child, so
  // there is no navigator path from here to a route named 'Home' — not
  // even through getParent(). Blindly calling navigation.replace('Home')
  // anyway is exactly what produces:
  //   "The action 'REPLACE' with payload {"name":"Home"} was not
  //   handled by any navigator."
  // supabase.auth.signUp() above already created the session, so if the
  // root component is listening for auth changes (it should be, given
  // Navbar's own onAuthStateChange effect), the swap to Main happens on
  // its own — no manual navigation call needed or possible from here.
  // This function only navigates when 'Home' is actually reachable, and
  // otherwise waits and lets you know if the automatic swap didn't
  // happen, instead of forcing a call that's guaranteed to warn.
  function safeNavigateHome() {
    const hasRoute = (nav, name) => {
      try {
        return !!nav?.getState?.()?.routeNames?.includes(name);
      } catch {
        return false;
      }
    };

    if (hasRoute(navigation, 'Home')) {
      navigation.replace('Home');
      return;
    }

    const parent = navigation.getParent ? navigation.getParent() : null;
    if (parent && hasRoute(parent, 'Home')) {
      parent.replace ? parent.replace('Home') : parent.navigate('Home');
      return;
    }

    // 'Home' isn't reachable from here — most likely because the root
    // hasn't re-rendered into Main yet. Give the auth-state listener a
    // moment to catch up rather than forcing a doomed navigation call;
    // only speak up if it still hasn't happened after a beat, since that
    // would mean the root's session listener isn't wired up.
    setTimeout(() => {
      if (hasRoute(navigation, 'Home') || (navigation.getParent && hasRoute(navigation.getParent(), 'Home'))) {
        return;
      }
      Alert.alert(
        'Account Created',
        "Your account is ready. If you're not taken to the app automatically, please reopen it."
      );
    }, 1500);
  }

async function handleSignup({ silent = false } = {}) {
  setLoading(true);

  try {
    const email = formData.email.trim().toLowerCase();
    const sanitizedPhone = sanitizePhone(formData.phone);
    const finalProfession =
      customProfession.trim() || formData.profession;

    let user = null;

    // =========================================================
    // 1) CREATE AUTH ACCOUNT
    // =========================================================

    const { data: authData, error: authError } =
      await supabase.auth.signUp({
        email,
        password: formData.password,
        options: {
          data: {
            full_name: formData.fullName.trim(),
          },
        },
      });

    if (authError) {
      const msg = authError.message?.toLowerCase?.() || '';

      const alreadyExists =
        msg.includes('already registered') ||
        msg.includes('user already registered') ||
        msg.includes('already exists');

      if (alreadyExists) {
        throw new Error(
          'This email is already registered. Please sign in, or reset your password if needed.'
        );
      }

      throw authError;
    }

    user = authData?.user;

    if (!user?.id) {
      throw new Error(
        'Unable to resolve authenticated user for profile creation.'
      );
    }


    // =========================================================
    // 2) CREATE PROFILE
    // =========================================================

    const profileData = {
      id: user.id,
      full_name: formData.fullName.trim(),
      email,
      phone: sanitizedPhone,
      date_of_birth: formData.dob,
      gender: formData.gender,
      is_provider: !!formData.isProvider,
      is_available: false,

      profession:
        formData.isProvider === true
          ? finalProfession
          : null,

      profession_icon:
        formData.isProvider === true
          ? PROFESSION_OPTIONS.find(
              (p) => p.value === finalProfession
            )?.icon || 'build'
          : null,

      updated_at: new Date().toISOString(),
    };

    const { error: profileError } =
      await supabase
        .from('profiles')
        .upsert(
          profileData,
          { onConflict: 'id' }
        );

    if (profileError) {
      throw profileError;
    }


    // =========================================================
    // 3) CACHE EXISTENCE CHECKS
    // =========================================================

    await setCachedExists(
      'email',
      email,
      true
    );

    await setCachedExists(
      'phone',
      sanitizedPhone,
      true
    );

    AsyncStorage
      .removeItem(DRAFT_CACHE_KEY)
      .catch(() => {});


    // =========================================================
    // 4) FINISH
    // =========================================================

    setCreatedUserId(user.id);

    if (!silent) {
      Alert.alert(
        'Account created',
        'Your account has been created successfully.'
      );
    }

    safeNavigateHome();

  } catch (error) {
    console.warn(
      'Signup failed:',
      error
    );

    Alert.alert(
      'Signup Failed',
      error.message ||
        'An unexpected error occurred.'
    );

  } finally {
    setLoading(false);
  }
}

  const progress = (currentStep / TOTAL_STEPS) * 100;

  function openLink(url) {
    Linking.openURL(url).catch(() => Alert.alert('Error', 'Unable to open link'));
  }

  function renderStepIndicators() {
    return (
      <View style={styles.stepIndicator}>
        {Array.from({ length: TOTAL_STEPS }).map((_, index) => {
          const step = index + 1;
          const active = step === currentStep;
          const completed = step < currentStep;

          if (step === 7 && formData.isProvider === false) return null;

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
  }

  function renderStepContent() {
    switch (currentStep) {
      case 1:
        return (
          <>
            <Text style={styles.title}>What's your name?</Text>
            <TextInput
              placeholder="Full Name"
              value={formData.fullName}
              onChangeText={(text) => updateField('fullName', text)}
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
              onChangeText={(text) => updateField('email', text)}
              style={styles.input}
              placeholderTextColor="#ccc"
            />
            {!!errors.email && <Text style={styles.error}>{errors.email}</Text>}

            <TextInput
              placeholder="Phone Number"
              keyboardType="phone-pad"
              value={formData.phone}
              onChangeText={(text) => updateField('phone', sanitizePhone(text))}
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
            <TouchableOpacity style={styles.datePickerTrigger} onPress={() => setShowDatePicker(true)}>
              <Text style={[styles.datePickerText, !formData.dob && { color: '#ccc' }]}>
                {formData.dob ? formData.dob : 'Tap to select Date of Birth'}
              </Text>
              <Icon name="calendar-today" size={20} color="#FF1493" />
            </TouchableOpacity>

            {!!errors.dob && <Text style={styles.error}>{errors.dob}</Text>}

            <Modal transparent visible={showDatePicker} animationType="fade">
              <View style={styles.modalOverlay}>
                <View style={styles.pickerCard}>
                  <Text style={styles.pickerTitle}>Set Birth Date</Text>

                  <View style={styles.pickerSelectionRow}>
                    <View style={styles.selectCol}>
                      <Text style={styles.selectLabel}>Year</Text>
                      <ScrollView style={styles.selectScroll}>
                        {years.map((y) => (
                          <TouchableOpacity
                            key={y}
                            style={[styles.selectItem, selectedYear === y && styles.selectedItemBg]}
                            onPress={() => setSelectedYear(y)}
                          >
                            <Text style={[styles.selectItemText, selectedYear === y && styles.selectedItemTextActive]}>
                              {y}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </View>

                    <View style={styles.selectCol}>
                      <Text style={styles.selectLabel}>Month</Text>
                      <ScrollView style={styles.selectScroll}>
                        {months.map((m) => (
                          <TouchableOpacity
                            key={m}
                            style={[styles.selectItem, selectedMonth === m && styles.selectedItemBg]}
                            onPress={() => setSelectedMonth(m)}
                          >
                            <Text style={[styles.selectItemText, selectedMonth === m && styles.selectedItemTextActive]}>
                              {m}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </View>

                    <View style={styles.selectCol}>
                      <Text style={styles.selectLabel}>Day</Text>
                      <ScrollView style={styles.selectScroll}>
                        {days.map((d) => (
                          <TouchableOpacity
                            key={d}
                            style={[styles.selectItem, selectedDay === d && styles.selectedItemBg]}
                            onPress={() => setSelectedDay(d)}
                          >
                            <Text style={[styles.selectItemText, selectedDay === d && styles.selectedItemTextActive]}>
                              {d}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </View>
                  </View>

                  <View style={styles.pickerActionRow}>
                    <TouchableOpacity style={styles.pickerCancelBtn} onPress={() => setShowDatePicker(false)}>
                      <Text style={styles.pickerCancelText}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.pickerConfirmBtn}
                      onPress={() => {
                        const formattedDate = `${selectedYear}-${selectedMonth}-${selectedDay}`;
                        updateField('dob', formattedDate);
                        setShowDatePicker(false);
                      }}
                    >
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
                onChangeText={(text) => updateField('password', text)}
                style={styles.input}
                placeholderTextColor="#ccc"
              />
              <TouchableOpacity style={styles.eyeIcon} onPress={() => setShowPassword(!showPassword)}>
                <Icon name={showPassword ? 'visibility' : 'visibility-off'} size={24} color="#777" />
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
            {GENDER_OPTIONS.map((option) => (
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
            <Text style={styles.title}>Would you like to offer your services?</Text>
            <Text style={styles.hint}>You can switch this on/off later from your Profile.</Text>

            <TouchableOpacity
              style={[
                styles.optionButton,
                formData.isProvider === true && styles.optionButtonSelected,
              ]}
              onPress={() => updateField('isProvider', true)}
            >
              <Text
                style={[
                  styles.optionText,
                  formData.isProvider === true && styles.optionTextSelected,
                ]}
              >
                Yes — I offer services
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.optionButton,
                formData.isProvider === false && styles.optionButtonSelected,
              ]}
              onPress={() => updateField('isProvider', false)}
            >
              <Text
                style={[
                  styles.optionText,
                  formData.isProvider === false && styles.optionTextSelected,
                ]}
              >
                No — I'm looking for services
              </Text>
            </TouchableOpacity>

            {!!errors.isProvider && <Text style={styles.error}>{errors.isProvider}</Text>}
          </>
        );

      case 7:
        return (
          <>
            <Text style={styles.title}>Select Your Profession</Text>
            <TextInput
              placeholder="Search professions..."
              value={professionSearch}
              onChangeText={setProfessionSearch}
              style={styles.input}
              placeholderTextColor="#ccc"
            />
            <ScrollView style={{ maxHeight: 280 }} nestedScrollEnabled>
              {PROFESSION_OPTIONS
                .filter((option) =>
                  option.value
                    .toLowerCase()
                    .includes(professionSearch.trim().toLowerCase())
                )
                .map((option) => (
                <TouchableOpacity
                  key={option.value}
                  style={[
                    styles.optionButton,
                    formData.profession === option.value &&
                      !customProfession &&
                      styles.optionButtonSelected,
                  ]}
                  onPress={() => {
                    setCustomProfession('');
                    updateField('profession', option.value);
                  }}
                >
                  <Text
                    style={[
                      styles.optionText,
                      formData.profession === option.value &&
                        !customProfession &&
                        styles.optionTextSelected,
                    ]}
                  >
                    {option.display}
                  </Text>
                </TouchableOpacity>
              ))}
              {PROFESSION_OPTIONS.filter((option) =>
                option.value
                  .toLowerCase()
                  .includes(professionSearch.trim().toLowerCase())
              ).length === 0 && (
                <Text style={[styles.hint, { textAlign: 'center', marginTop: 10 }]}>
                  No matching professions — try the custom field below.
                </Text>
              )}
            </ScrollView>

            <Text style={[styles.hint, { marginTop: 15, fontWeight: '600' }]}>
              Or specify custom trade:
            </Text>
            <TextInput
              placeholder="e.g. Marketer, Welder Specialist"
              value={customProfession}
              onChangeText={(text) => {
                setCustomProfession(text);
                if (text.trim() !== '') updateField('profession', '');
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
              <Text style={styles.reviewText}>Phone: {formData.phone}</Text>
              <Text style={styles.reviewText}>
                Age: {calculateAge(formData.dob)} ({formData.dob})
              </Text>
              <Text style={styles.reviewText}>
                Account Type: {formData.isProvider ? '👷 Provider' : '🧑 Customer'}
              </Text>

              {formData.isProvider && (
                <Text style={styles.reviewText}>
                  Trade/Profession: {customProfession.trim() || formData.profession || 'Not selected'}
                </Text>
              )}
            </View>

            <Text style={styles.title}>Verify Email</Text>
            <Text style={styles.hint}>Verify your email before creating your account.</Text>

            {!otpSent && (
              <TouchableOpacity style={styles.nextBtn} onPress={sendOTP} disabled={sendingOtp}>
                {sendingOtp ? <ActivityIndicator color="#fff" /> : <Text style={styles.nextText}>Send OTP</Text>}
              </TouchableOpacity>
            )}

            {otpSent && !otpVerified && (
              <>
                <Text style={[styles.hint, { textAlign: 'center' }]}>
                  Enter the 6-digit code sent to {formData.email}
                </Text>

                <View style={styles.otpContainer}>
                  {otp.map((digit, index) => (
                    <TextInput
                      key={index}
                      ref={(ref) => (otpRefs.current[index] = ref)}
                      style={styles.otpInput}
                      maxLength={1}
                      keyboardType="numeric"
                      value={digit}
                      onChangeText={(text) => handleOtpChange(text, index)}
                      onKeyPress={({ nativeEvent }) => {
                        if (nativeEvent.key === 'Backspace' && digit === '' && index > 0) {
                          otpRefs.current[index - 1]?.focus();
                        }
                      }}
                    />
                  ))}
                </View>

                <TouchableOpacity
                  style={{ marginTop: 15, alignItems: 'center' }}
                  onPress={handleResendOtp}
                  disabled={resendCooldown > 0 || sendingOtp}
                >
                  <Text style={{ color: resendCooldown > 0 ? '#ccc' : '#FF1493', fontWeight: '600' }}>
                    {resendCooldown > 0 ? `Resend OTP in ${resendCooldown}s` : 'Resend OTP'}
                  </Text>
                </TouchableOpacity>
              </>
            )}

            {otpVerified && (
              <>
                <View
                  style={{
                    backgroundColor: '#E8F5E9',
                    padding: 15,
                    borderRadius: 12,
                    marginTop: 20,
                    alignItems: 'center',
                  }}
                >
                  <Icon name="check-circle" size={40} color="green" />
                  <Text
                    style={{
                      marginTop: 10,
                      color: 'green',
                      fontSize: 18,
                      fontWeight: 'bold',
                    }}
                  >
                    ✓ Email Verified
                  </Text>
                  <Text style={{ color: '#555', textAlign: 'center', marginTop: 5 }}>
                    Your email has been verified successfully.
                  </Text>
                </View>

                <Text style={[styles.hint, { marginTop: 15, textAlign: 'center' }]}>
                  Press "Finish" below to complete your signup.
                </Text>

                <TouchableOpacity
                  style={[styles.nextBtn, { marginTop: 15 }, loading && styles.disabledBtn]}
                  onPress={() => handleSignup()}
                  disabled={loading}
                >
                  {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.nextText}>Finish</Text>}
                </TouchableOpacity>
              </>
            )}
          </>
        );

      case 9:
        return (
          <View style={styles.successContainer}>
            <Icon name="check-circle" size={80} color="#FF1493" />
            <Text style={styles.successTitle}>Account Created!</Text>
            <Text style={styles.successText}>You're ready to use Fastme.</Text>
            <Text style={[styles.successText, { marginTop: 6, fontSize: 13 }]}>
              You can set location from Complete Profile.
            </Text>
            <TouchableOpacity
              style={[styles.nextBtn, { marginTop: 20 }]}
              onPress={safeNavigateHome}
            >
              <Text style={styles.nextText}>Go to Home</Text>
            </TouchableOpacity>
          </View>
        );

      default:
        return null;
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'android' ? 24 : 0}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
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
            {currentStep > 1 && currentStep < TOTAL_STEPS && (
              <TouchableOpacity style={styles.backBtn} onPress={handleBack}>
                <Text style={styles.backText}>Back</Text>
              </TouchableOpacity>
            )}

              {currentStep !== TOTAL_STEPS && currentStep !== 8 && (
            <TouchableOpacity
              style={[styles.nextBtn, loading && styles.disabledBtn]}
              onPress={handleNext}
              disabled={loading}
            >
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.nextText}>Next</Text>}
            </TouchableOpacity>
          )}
          </View>

          {currentStep < TOTAL_STEPS && (
            <TouchableOpacity onPress={safeNavigateToLogin} style={{ marginTop: 20, alignItems: 'center' }}>
              <Text style={{ color: '#FF1493', fontSize: 16, fontWeight: '600' }}>
                Already have an account? Sign In
              </Text>
            </TouchableOpacity>
          )}

          <View style={styles.legalLinks}>
            <Text style={styles.legalText}>
              By creating an account, you agree to our{' '}
              <Text style={styles.linkText} onPress={() => openLink(TERMS_URL)}>
                Terms and Conditions
              </Text>{' '}
              and{' '}
              <Text style={styles.linkText} onPress={() => openLink(PRIVACY_URL)}>
                Privacy Policy
              </Text>
            </Text>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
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
  otpContainer: { flexDirection: 'row', justifyContent: 'space-between', marginVertical: 16 },
  otpInput: { width: 45, height: 50, borderWidth: 2, borderColor: '#FFB6D9', borderRadius: 10, textAlign: 'center', fontSize: 20, fontWeight: '700', color: '#333', backgroundColor: '#fff' },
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
  disabledBtn: { opacity: 0.7 },
  legalLinks: { marginTop: 25, paddingHorizontal: 10 },
  legalText: { fontSize: 13, color: '#777', textAlign: 'center', lineHeight: 18 },
  linkText: { color: '#FF1493', textDecorationLine: 'underline' },
});