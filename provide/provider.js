import React, { useState, useEffect } from 'react';
import {
  SafeAreaView,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  TextInput,
  FlatList,
  Modal,
  ActivityIndicator,
  Alert,
  Dimensions,
  StatusBar,
  RefreshControl,
  Linking,
} from 'react-native';

import * as Location from 'expo-location';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { supabase } from '../confi/supabase';

const { width } = Dimensions.get('window');

export default function UserDashboard({ navigation }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [providers, setProviders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [userLocation, setUserLocation] = useState({ lat: null, lng: null });
  const [locationAddress, setLocationAddress] = useState('Getting location...');
  const [activeBooking, setActiveBooking] = useState(null);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [showQuickProfile, setShowQuickProfile] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [requestBadge, setRequestBadge] = useState(0);
  const [showActionsMenu, setShowActionsMenu] = useState(false);

  useEffect(() => {
    initializeApp();
  }, []);

  async function initializeApp() {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) {
        navigation?.navigate('AuthStack', { screen: 'Login' });
        return;
      }

      setCurrentUser(session.user);
      
      const location = await loadUserLocation(session.user.id); 
      await loadProviders(session.user.id, location); 
      await loadActiveBooking(session.user.id);
      
      updateBadges(session.user.id);
      subscribeToBookings(session.user.id);
      subscribeToMessages(session.user.id);
    } catch (error) {
      console.error('App initialization error:', error);
    }
  }

  async function loadUserLocation(userId) {
    try {
      // First, try to load from user profile
      const { data: profile } = await supabase
        .from('profiles')
        .select('latitude, longitude, address')
        .eq('id', userId)
        .maybeSingle();

      if (profile?.latitude && profile?.longitude) {
        const location = { lat: profile.latitude, lng: profile.longitude };
        setUserLocation(location);
        setLocationAddress(profile.address || `${profile.latitude.toFixed(4)}, ${profile.longitude.toFixed(4)}`);
        return location;
      }

      // Check if location services are enabled on device
      const { locationServicesEnabled } = await Location.getProviderStatusAsync();
      
      if (!locationServicesEnabled) {
        console.warn('Location services disabled on device');
        setLocationAddress('Enable location services to find nearby professionals');
        return { lat: null, lng: null };
      }

      // Request foreground location permission
      const { status } = await Location.requestForegroundPermissionsAsync();
      
      if (status !== 'granted') {
        console.warn('Location permission not granted:', status);
        setLocationAddress('Location permission required');
        return { lat: null, lng: null };
      }

      // Try to get current position with timeout
      try {
        const location_data = await Location.getCurrentPositionAsync({ 
          accuracy: Location.Accuracy.Balanced,
          timeout: 8000, // 8 second timeout
          maxAge: 600000, // Accept cached location up to 10 minutes old
        });

        const location = { 
          lat: location_data.coords.latitude, 
          lng: location_data.coords.longitude 
        };

        setUserLocation(location);
        
        // Format address with coordinates
        const formattedAddress = `${location_data.coords.latitude.toFixed(4)}, ${location_data.coords.longitude.toFixed(4)}`;
        setLocationAddress(formattedAddress);

        // Save location to profile
        await supabase
          .from('profiles')
          .update({
            latitude: location_data.coords.latitude,
            longitude: location_data.coords.longitude,
            updated_at: new Date().toISOString(),
          })
          .eq('id', userId)
          .select();

        return location;

      } catch (positionError) {
        console.error('getCurrentPositionAsync error:', positionError.message);
        
        // If getCurrentPositionAsync fails, try getLastKnownPositionAsync as fallback
        try {
          const lastLocation = await Location.getLastKnownPositionAsync();
          
          if (lastLocation) {
            const location = { 
              lat: lastLocation.coords.latitude, 
              lng: lastLocation.coords.longitude 
            };
            setUserLocation(location);
            setLocationAddress(`${lastLocation.coords.latitude.toFixed(4)}, ${lastLocation.coords.longitude.toFixed(4)} (last known)`);
            return location;
          }
        } catch (fallbackError) {
          console.error('Fallback location error:', fallbackError.message);
        }

        // If all location methods fail, set a message and return null coords
        setLocationAddress('Location unavailable - please update manually');
        return { lat: null, lng: null };
      }

    } catch (error) {
      console.error('loadUserLocation error:', error);
      setLocationAddress('Unable to get location');
      return { lat: null, lng: null };
    }
  }

  async function loadProviders(userId, location) {
    setLoading(true);
    try {
      // Query all artisan professionals
      const { data: providers, error } = await supabase
        .from('profiles')
        .select('id,full_name,avatar_url,latitude,longitude,user_role,profession,address,bio')
        .eq('user_role', 'artisan')
        .neq('id', userId);

      if (error) throw error;

      // Get user's current bookings
      const { data: bookings } = await supabase
        .from('bookings')
        .select('provider_id,status')
        .eq('user_id', userId)
        .in('status', ['pending', 'accepted']);

      const bookingMap = new Map(bookings?.map(b => [b.provider_id, b]) || []);

      // Calculate distance for each provider
      const providersWithDistance = providers.map(p => ({
        ...p,
        distance: location.lat && location.lng 
          ? calculateDistance(location.lat, location.lng, p.latitude, p.longitude)
          : null,
        bookingStatus: bookingMap.get(p.id)?.status || null,
        area: getMajorArea(p.address),
      }));

      setProviders(providersWithDistance);
    } catch (error) {
      console.error('loadProviders error:', error);
      Alert.alert('Error', 'Failed to load professionals');
    } finally {
      setLoading(false);
    }
  }

  async function loadActiveBooking(userId) {
    try {
      const { data } = await supabase
        .from('bookings')
        .select('*, profiles!provider_id(full_name, phone, latitude, longitude, avatar_url, profession)')
        .eq('user_id', userId)
        .in('status', ['accepted', 'fulfilled'])
        .order('updated_at', { ascending: false })
        .limit(1);

      if (data?.length) {
        setActiveBooking(data[0]);
      } else {
        setActiveBooking(null);
      }
    } catch (error) {
      console.error('Booking error:', error);
    }
  }

  function subscribeToBookings(userId) {
    supabase
      .channel(`bookings:user:${userId}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'bookings', filter: `user_id=eq.${userId}` },
        async (payload) => {
          if (payload.eventType === 'UPDATE' && payload.new.status === 'accepted') {
            const { data: provider } = await supabase
              .from('profiles')
              .select('full_name, avatar_url')
              .eq('id', payload.new.provider_id)
              .maybeSingle();

            if (provider) {
              Alert.alert('🎉 Request Accepted!', `${provider.full_name} accepted your request!`);
            }
          }
          await loadProviders(userId, userLocation);
          await loadActiveBooking(userId);
        }
      )
      .subscribe();
  }

  function subscribeToMessages(userId) {
    supabase
      .channel('chat-updates')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, () => updateBadges(userId))
      .subscribe();
  }

  async function updateBadges(userId) {
    try {
      const { count: unread } = await supabase
        .from('chat_messages')
        .select('*', { count: 'exact' })
        .eq('to_user', userId)
        .eq('is_read', false);

      const { data: pendingRequests } = await supabase
        .from('bookings')
        .select('id')
        .eq('user_id', userId)
        .eq('status', 'pending');

      setUnreadCount(unread || 0);
      setRequestBadge(pendingRequests?.length || 0);
    } catch (error) {
      console.error('Badge update error:', error);
    }
  }

  function calculateDistance(lat1, lng1, lat2, lng2) {
    if (!lat1 || !lng1 || !lat2 || !lng2) return null;
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function getMajorArea(address) {
    if (!address) return 'Nearby';
    const first = address.split(',')[0].trim();
    return first.replace(/road|rd|street|st|avenue|ave|close|crescent|junction/gi, '').trim();
  }

  async function handleRequest(providerId) {
    if (!currentUser) {
      Alert.alert('Not Logged In', 'Please log in first');
      return;
    }

    Alert.alert(
      'Connect with Artisan?',
      'Do you want to send a connection request to this professional?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Connect',
          onPress: async () => {
            try {
              const { error } = await supabase
                .from('bookings')
                .insert({
                  user_id: currentUser.id,
                  provider_id: providerId,
                  status: 'pending',
                  user_latitude: userLocation.lat,
                  user_longitude: userLocation.lng,
                  user_address: locationAddress,
                });

              if (error) throw error;

              await loadProviders(currentUser.id, userLocation);
              updateBadges(currentUser.id);
              Alert.alert('Success', 'Your request has been sent! 🎉');
            } catch (error) {
              console.error('handleRequest error:', error);
              Alert.alert('Error', 'Failed to send request');
            }
          },
        },
      ]
    );
  }

  async function handleCancel(bookingId, providerId) {
    Alert.alert(
      'Cancel Request?',
      'Are you sure? This action cannot be undone.',
      [
        { text: 'No', style: 'cancel' },
        {
          text: 'Yes, Cancel',
          style: 'destructive',
          onPress: async () => {
            try {
              await supabase.from('bookings').delete().eq('user_id', currentUser.id).eq('provider_id', providerId);
              await loadProviders(currentUser.id, userLocation);
              updateBadges(currentUser.id);
              Alert.alert('Success', 'Request cancelled');
            } catch (error) {
              console.error('handleCancel error:', error);
              Alert.alert('Error', 'Failed to cancel request');
            }
          },
        },
      ]
    );
  }

  async function handleSearch(query) {
    setSearchQuery(query);
    if (query.length < 2) {
      setSearchResults([]);
      return;
    }

    setSearching(true);
    try {
      // Search professionals by profession, name, and location address
      const { data } = await supabase
        .from('profiles')
        .select('id, full_name, avatar_url, address, user_role, profession')
        .eq('user_role', 'artisan')
        .or(`full_name.ilike.%${query}%,address.ilike.%${query}%,profession.ilike.%${query}%`)
        .limit(15);

      setSearchResults(data || []);
    } catch (error) {
      console.error('handleSearch error:', error);
      Alert.alert('Error', 'Search failed');
    } finally {
      setSearching(false);
    }
  }

  async function loadProfilePreview(userId) {
    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('id, full_name, avatar_url, cover_url, bio, address, latitude, longitude, age, rating, profession')
        .eq('id', userId)
        .maybeSingle();

      if (profile) {
        const distance = userLocation.lat && userLocation.lng
          ? calculateDistance(userLocation.lat, userLocation.lng, profile.latitude, profile.longitude)
          : null;
        
        setSelectedProfile({
          ...profile,
          distance: distance?.toFixed(1),
          area: profile.address?.split(',')[0] || 'Nearby',
        });
        setShowQuickProfile(true);
      }
    } catch (error) {
      console.error('loadProfilePreview error:', error);
      Alert.alert('Error', 'Failed to load profile');
    }
  }

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      const location = await loadUserLocation(currentUser.id);
      await loadProviders(currentUser.id, location);
      await loadActiveBooking(currentUser.id);
      updateBadges(currentUser.id);
    } catch (error) {
      console.error('onRefresh error:', error);
    } finally {
      setRefreshing(false);
    }
  };

  const sortedProviders = [...providers].sort((a, b) => {
    const distA = a.distance || Infinity;
    const distB = b.distance || Infinity;
    return distA - distB;
  });

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.logo}>Fastme</Text>
        <View style={styles.headerIcons}>
          <TouchableOpacity style={styles.headerBtn} onPress={() => navigation?.navigate('History')}>
            <Icon name="history" size={24} color="#1F2937" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerBtn} onPress={() => setShowLocationModal(true)}>
            <Icon name="location-on" size={24} color="#1F2937" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerBtn} onPress={() => setShowSearchModal(true)}>
            <Icon name="search" size={24} color="#1F2937" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerBtn}>
            <Icon name="notifications-none" size={24} color="#1F2937" />
            {requestBadge > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{requestBadge > 99 ? '99+' : requestBadge}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#EC4899" />}
      >
        {/* Active Booking */}
        {activeBooking && (
          <View style={styles.activeBookingCard}>
            <View style={styles.activeBookingHeader}>
              <View>
                <Text style={styles.activeBookingLabel}>Active Job Connection</Text>
                <Text style={styles.activeBookingProvider}>{activeBooking.profiles?.full_name}</Text>
                <Text style={styles.professionTextTag}>{activeBooking.profiles?.profession || 'Artisan'}</Text>
              </View>
              <View style={[styles.statusBadge, { backgroundColor: '#FCE7F3' }]}>
                <Text style={styles.statusBadgeText}>{activeBooking.status}</Text>
              </View>
            </View>

            {activeBooking.profiles?.phone && (
              <View style={styles.contactSection}>
                <Icon name="phone" size={18} color="#6B7280" />
                <TouchableOpacity onPress={() => Linking.openURL(`tel:${activeBooking.profiles.phone}`)}>
                  <Text style={styles.phoneNumber}>{activeBooking.profiles.phone}</Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.activeBookingActions}>
              <TouchableOpacity
                style={styles.actionButton}
                onPress={() => navigation?.navigate('Chat', {
                  with: activeBooking.provider_id,
                  name: activeBooking.profiles?.full_name,
                })}
              >
                <Icon name="message" size={18} color="#fff" />
                <Text style={styles.actionButtonText}>Message</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionButton, { backgroundColor: '#10B981' }]}
                onPress={() => setShowActionsMenu(!showActionsMenu)}
              >
                <Icon name="map" size={18} color="#fff" />
                <Text style={styles.actionButtonText}>Map</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Nearby Carousel Row */}
        {sortedProviders.length > 0 && (
          <View style={styles.nearestSection}>
            <Text style={styles.sectionTitle}>Nearby Professionals</Text>
            <FlatList
              horizontal
              scrollEnabled
              showsHorizontalScrollIndicator={false}
              data={sortedProviders.slice(0, 10)}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.nearestCard}
                  onPress={() => loadProfilePreview(item.id)}
                >
                  <Image
                    source={{ uri: item.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(item.full_name)}` }}
                    style={styles.nearestAvatar}
                  />
                  <View style={styles.nearestInfo}>
                    <Text style={styles.nearestName}>{item.full_name.split(' ')[0]}</Text>
                    <Text style={styles.nearestProfessionText}>{item.profession || 'Specialist Provider'}</Text>
                    <Text style={styles.nearestDistance}>
                      {item.distance ? item.distance.toFixed(1) : '—'} km away
                    </Text>
                  </View>
                </TouchableOpacity>
              )}
              contentContainerStyle={styles.carouselContainer}
            />
          </View>
        )}

        {/* Grid Layout Section */}
        {loading && !refreshing ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#EC4899" />
            <Text style={styles.loadingText}>Loading professionals...</Text>
          </View>
        ) : sortedProviders.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Icon name="explore" size={56} color="#E5E7EB" />
            <Text style={styles.emptyText}>No professionals found nearby</Text>
            <Text style={styles.emptySubtext}>Expand your search criteria or retry shortly</Text>
          </View>
        ) : (
          <>
            <Text style={styles.sectionTitle}>All Professionals</Text>
            <View style={styles.providersGrid}>
              {sortedProviders.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={styles.providerCard}
                  onPress={() => loadProfilePreview(item.id)}
                  activeOpacity={0.8}
                >
                  <View style={styles.imageContainer}>
                    <Image
                      source={{ uri: item.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(item.full_name)}` }}
                      style={styles.providerImage}
                    />
                    <View style={styles.distanceBadge}>
                      <Icon name="my-location" size={12} color="#fff" />
                      <Text style={styles.distanceBadgeText}>{item.distance ? item.distance.toFixed(0) : '—'}km</Text>
                    </View>
                  </View>

                  <View style={styles.cardContent}>
                    <View style={styles.nameRatingRow}>
                      <Text style={styles.providerName} numberOfLines={1}>{item.full_name.split(' ')[0]}</Text>
                      <View style={styles.ratingBadge}>
                        <Icon name="star" size={14} color="#FBBF24" />
                        <Text style={styles.ratingText}>4.8</Text>
                      </View>
                    </View>

                    <View style={styles.professionRow}>
                      <Text style={styles.professionText} numberOfLines={1}>{item.profession || 'Artisan Specialist'}</Text>
                    </View>

                    <View style={styles.locationRow}>
                      <Icon name="location-on" size={14} color="#9CA3AF" />
                      <Text style={styles.locationText} numberOfLines={1}>{item.area}</Text>
                    </View>

                    <Text style={styles.bioText} numberOfLines={2}>
                      {item.bio || 'Professional artisan focused on high-quality delivery.'}
                    </Text>

                    {item.bookingStatus === 'pending' ? (
                      <TouchableOpacity
                        style={[styles.connectButton, styles.cancelButton]}
                        onPress={() => handleCancel(item.id, item.id)}
                      >
                        <Icon name="check-circle" size={16} color="#fff" />
                        <Text style={styles.connectButtonText}>Request Sent</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={styles.connectButton}
                        onPress={() => handleRequest(item.id)}
                      >
                        <Icon name="add" size={16} color="#fff" />
                        <Text style={styles.connectButtonText}>Connect</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          </>
        )}
      </ScrollView>

      {/* Location Modal */}
      <Modal visible={showLocationModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Update Location</Text>
              <TouchableOpacity onPress={() => setShowLocationModal(false)}>
                <Icon name="close" size={24} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <View style={styles.locationDisplayBox}>
              <Icon name="location-on" size={20} color="#EC4899" />
              <Text style={styles.locationDisplay}>{locationAddress}</Text>
            </View>

            <TextInput
              style={styles.modalInput}
              placeholder="Enter your address..."
              placeholderTextColor="#D1D5DB"
              value={locationAddress}
              onChangeText={setLocationAddress}
            />

            <TouchableOpacity style={styles.saveBtn}>
              <Text style={styles.saveBtnText}>Save Location</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Search Modal */}
      <Modal visible={showSearchModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Search Professionals</Text>
              <TouchableOpacity onPress={() => setShowSearchModal(false)}>
                <Icon name="close" size={24} color="#6B7280" />
              </TouchableOpacity>
            </View>

            <View style={styles.searchInputWrapper}>
              <Icon name="search" size={20} color="#9CA3AF" />
              <TextInput
                style={styles.searchInput}
                placeholder="Search name, location, or trade..."
                placeholderTextColor="#D1D5DB"
                value={searchQuery}
                onChangeText={handleSearch}
              />
            </View>

            {searching ? (
              <ActivityIndicator size="large" color="#EC4899" style={{ marginTop: 20 }} />
            ) : searchResults.length > 0 ? (
              <FlatList
                scrollEnabled
                data={searchResults}
                keyExtractor={(item) => item.id}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={styles.searchResultItem}
                    onPress={() => {
                      loadProfilePreview(item.id);
                      setShowSearchModal(false);
                    }}
                  >
                    <Image
                      source={{ uri: item.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(item.full_name)}` }}
                      style={styles.searchResultAvatar}
                    />
                    <View style={styles.searchResultInfo}>
                      <Text style={styles.searchResultName}>{item.full_name}</Text>
                      <Text style={styles.searchProfessionText}>{item.profession || 'Artisan'}</Text>
                      <Text style={styles.searchResultMeta} numberOfLines={1}>
                        {item.address ? item.address.substring(0, 40) : 'No location'}
                      </Text>
                    </View>
                    <Icon name="chevron-right" size={20} color="#D1D5DB" />
                  </TouchableOpacity>
                )}
              />
            ) : searchQuery.length > 1 ? (
              <View style={styles.noResultsContainer}>
                <Icon name="search-off" size={40} color="#E5E7EB" />
                <Text style={styles.noResultsText}>No professionals found</Text>
              </View>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Quick Profile Modal */}
      <Modal visible={showQuickProfile} transparent animationType="fade">
        <View style={styles.quickProfileOverlay}>
          <View style={styles.quickProfileContainer}>
            <TouchableOpacity
              style={styles.quickProfileClose}
              onPress={() => setShowQuickProfile(false)}
            >
              <Icon name="close" size={24} color="#6B7280" />
            </TouchableOpacity>

            {selectedProfile && (
              <>
                <View style={styles.profileImageWrapper}>
                  <Image
                    source={{ uri: selectedProfile.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(selectedProfile.full_name)}` }}
                    style={styles.quickProfileAvatar}
                  />
                  <View style={styles.onlineDot} />
                </View>

                <Text style={styles.quickProfileName}>{selectedProfile.full_name}</Text>
                <Text style={styles.quickProfileProfession}>{selectedProfile.profession || 'Professional Provider'}</Text>
                
                <View style={styles.quickProfileMeta}>
                  <View style={styles.metaItem}>
                    <Icon name="done" size={14} color="#10B981" />
                    <Text style={styles.quickProfileMetaText}>Available</Text>
                  </View>
                  <View style={styles.metaItem}>
                    <Icon name="location-on" size={14} color="#6B7280" />
                    <Text style={styles.quickProfileMetaText}>~{selectedProfile.distance} km</Text>
                  </View>
                  <View style={styles.metaItem}>
                    <Icon name="place" size={14} color="#6B7280" />
                    <Text style={styles.quickProfileMetaText}>{selectedProfile.area}</Text>
                  </View>
                </View>

                <View style={styles.quickStats}>
                  <View style={styles.statItem}>
                    <Text style={styles.statValue}>{selectedProfile.age || '—'}</Text>
                    <Text style={styles.statLabel}>Age</Text>
                  </View>
                  <View style={styles.divider} />
                  <View style={styles.statItem}>
                    <View style={styles.ratingContainer}>
                      <Icon name="star" size={16} color="#FBBF24" />
                      <Text style={styles.statValue}>{selectedProfile.rating?.toFixed(1) || '4.8'}</Text>
                    </View>
                    <Text style={styles.statLabel}>Rating</Text>
                  </View>
                  <View style={styles.divider} />
                  <View style={styles.statItem}>
                    <Icon name="build" size={18} color="#F59E0B" />
                    <Text style={styles.statLabel}>Verified</Text>
                  </View>
                </View>

                <Text style={styles.quickBio}>{selectedProfile.bio || 'Verified expert professional focused on exceptional local task execution.'}</Text>

                <TouchableOpacity
                  style={styles.quickActionBtn}
                  onPress={() => {
                    navigation?.navigate('Chat', {
                      with: selectedProfile.id,
                      name: selectedProfile.full_name,
                    });
                    setShowQuickProfile(false);
                  }}
                >
                  <Icon name="message" size={18} color="#fff" />
                  <Text style={styles.quickActionBtnText}>Send Message</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.quickActionBtnSecondary}
                  onPress={() => {
                    navigation?.navigate('Profile', { userId: selectedProfile.id });
                    setShowQuickProfile(false);
                  }}
                >
                  <Icon name="account-circle" size={18} color="#EC4899" />
                  <Text style={styles.quickActionBtnSecondaryText}>View Full Profile</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F9FAFB' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 16, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  logo: { fontSize: 24, fontWeight: '700', color: '#1F2937', letterSpacing: 0.5 },
  headerIcons: { flexDirection: 'row', gap: 16 },
  headerBtn: { padding: 8, position: 'relative' },
  badge: { position: 'absolute', top: -6, right: -6, backgroundColor: '#EC4899', borderRadius: 10, width: 20, height: 20, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: '#fff' },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  content: { flex: 1, paddingHorizontal: 16, paddingVertical: 12 },
  activeBookingCard: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, marginBottom: 24, borderLeftWidth: 4, borderLeftColor: '#EC4899', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 2, elevation: 2 },
  activeBookingHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 },
  activeBookingLabel: { fontSize: 12, fontWeight: '600', color: '#6B7280', textTransform: 'uppercase', letterSpacing: 0.5 },
  activeBookingProvider: { fontSize: 18, fontWeight: '700', color: '#1F2937', marginTop: 4 },
  professionTextTag: { fontSize: 13, fontWeight: '600', color: '#EC4899', marginTop: 2 },
  statusBadge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  statusBadgeText: { fontSize: 12, fontWeight: '600', color: '#BE185D', textTransform: 'capitalize' },
  contactSection: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, marginBottom: 12, paddingHorizontal: 12, backgroundColor: '#F9FAFB', borderRadius: 10 },
  phoneNumber: { fontSize: 16, fontWeight: '700', color: '#EC4899' },
  activeBookingActions: { flexDirection: 'row', gap: 12, marginTop: 16 },
  actionButton: { flex: 1, backgroundColor: '#EC4899', borderRadius: 10, paddingVertical: 12, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 },
  actionButtonText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: '#1F2937', marginBottom: 16 },
  nearestSection: { marginBottom: 28 },
  carouselContainer: { paddingRight: 16 },
  nearestCard: { backgroundColor: '#FFFFFF', borderRadius: 12, padding: 12, marginRight: 12, width: width - 80, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 2, elevation: 2 },
  nearestAvatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#E5E7EB' },
  nearestInfo: { flex: 1 },
  nearestName: { fontSize: 16, fontWeight: '700', color: '#1F2937', marginBottom: 2 },
  nearestProfessionText: { fontSize: 13, color: '#EC4899', fontWeight: '600', marginBottom: 4 },
  nearestDistance: { fontSize: 12, color: '#6B7280', fontWeight: '500' },
  loadingContainer: { justifyContent: 'center', alignItems: 'center', paddingVertical: 48 },
  loadingText: { marginTop: 12, color: '#6B7280', fontSize: 14, fontWeight: '500' },
  emptyContainer: { justifyContent: 'center', alignItems: 'center', paddingVertical: 60 },
  emptyText: { marginTop: 16, color: '#374151', fontSize: 16, fontWeight: '600' },
  emptySubtext: { marginTop: 8, color: '#9CA3AF', fontSize: 14 },
  providersGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, marginBottom: 20 },
  providerCard: { width: (width - 44) / 2, backgroundColor: '#FFFFFF', borderRadius: 16, overflow: 'hidden', marginBottom: 4, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 2, elevation: 2 },
  imageContainer: { width: '100%', height: 140, overflow: 'hidden', position: 'relative', backgroundColor: '#E5E7EB' },
  providerImage: { width: '100%', height: '100%' },
  distanceBadge: { position: 'absolute', top: 8, right: 8, backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, flexDirection: 'row', alignItems: 'center', gap: 4 },
  distanceBadgeText: { color: '#fff', fontSize: 11, fontWeight: '600' },
  cardContent: { padding: 12, backgroundColor: '#FFFFFF' },
  nameRatingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  providerName: { fontSize: 16, fontWeight: '700', color: '#1F2937', flex: 1, marginRight: 4 },
  ratingBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#FEF3C7', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6 },
  ratingText: { fontSize: 11, fontWeight: '600', color: '#92400E' },
  professionRow: { marginBottom: 6 },
  professionText: { fontSize: 13, fontWeight: '600', color: '#EC4899' },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  locationText: { fontSize: 12, color: '#6B7280', fontWeight: '500', flex: 1 },
  bioText: { fontSize: 12, color: '#6B7280', marginBottom: 12, lineHeight: 16 },
  connectButton: { backgroundColor: '#EC4899', borderRadius: 10, paddingVertical: 10, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 },
  cancelButton: { backgroundColor: '#10B981' },
  connectButtonText: { color: '#fff', fontWeight: '600', fontSize: 12 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 40, maxHeight: '85%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  modalTitle: { fontSize: 18, fontWeight: '700', color: '#1F2937' },
  locationDisplayBox: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 12, backgroundColor: '#FDF2F8', borderRadius: 10, marginBottom: 16, borderLeftWidth: 3, borderLeftColor: '#EC4899' },
  locationDisplay: { fontSize: 14, color: '#1F2937', fontWeight: '500', flex: 1 },
  modalInput: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, marginBottom: 16, color: '#1F2937', backgroundColor: '#F9FAFB' },
  searchInputWrapper: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#F9FAFB', marginBottom: 16 },
  searchInput: { flex: 1, fontSize: 14, color: '#1F2937' },
  saveBtn: { backgroundColor: '#EC4899', borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  saveBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  searchResultItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  searchResultAvatar: { width: 48, height: 48, borderRadius: 24, marginRight: 12, backgroundColor: '#E5E7EB' },
  searchResultInfo: { flex: 1 },
  searchResultName: { fontSize: 15, fontWeight: '600', color: '#1F2937' },
  searchProfessionText: { fontSize: 12, color: '#EC4899', fontWeight: '600', marginTop: 2 },
  searchResultMeta: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  noResultsContainer: { justifyContent: 'center', alignItems: 'center', paddingVertical: 40 },
  noResultsText: { marginTop: 12, color: '#6B7280', fontSize: 14 },
  quickProfileOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center' },
  quickProfileContainer: { backgroundColor: '#FFFFFF', borderRadius: 24, padding: 20, width: width - 40, maxHeight: '80%' },
  quickProfileClose: { alignSelf: 'flex-end', marginBottom: 12 },
  profileImageWrapper: { position: 'relative', width: 100, height: 100, alignSelf: 'center', marginBottom: 12 },
  quickProfileAvatar: { width: 100, height: 100, borderRadius: 50, backgroundColor: '#E5E7EB' },
  onlineDot: { position: 'absolute', bottom: 0, right: 0, width: 22, height: 22, borderRadius: 11, backgroundColor: '#10B981', borderWidth: 3, borderColor: '#fff' },
  quickProfileName: { fontSize: 22, fontWeight: '700', color: '#1F2937', textAlign: 'center', marginBottom: 2 },
  quickProfileProfession: { fontSize: 15, fontWeight: '600', color: '#EC4899', textAlign: 'center', marginBottom: 12 },
  quickProfileMeta: { flexDirection: 'row', justifyContent: 'center', gap: 16, marginBottom: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  quickProfileMetaText: { fontSize: 12, color: '#6B7280', fontWeight: '500' },
  quickStats: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', marginVertical: 10, paddingVertical: 10 },
  statItem: { alignItems: 'center', flex: 1 },
  divider: { width: 1, height: 24, backgroundColor: '#E5E7EB' },
  ratingContainer: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statValue: { fontSize: 16, fontWeight: '700', color: '#EC4899', marginTop: 2 },
  statLabel: { fontSize: 11, color: '#6B7280', marginTop: 2, fontWeight: '500' },
  quickBio: { fontSize: 13, color: '#6B7280', textAlign: 'center', marginVertical: 12, lineHeight: 18 },
  quickActionBtn: { backgroundColor: '#EC4899', borderRadius: 12, paddingVertical: 12, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 12 },
  quickActionBtnText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  quickActionBtnSecondary: { backgroundColor: '#F3F4F6', borderRadius: 12, paddingVertical: 12, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 10, borderWidth: 1, borderColor: '#E5E7EB' },
  quickActionBtnSecondaryText: { color: '#EC4899', fontWeight: '600', fontSize: 14 }
});