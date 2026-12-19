import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  TextInput,
  ScrollView,
  useWindowDimensions
} from 'react-native';
import {
  Watch,
  HeartPulse,
  Activity,
  Package,
  CheckCircle2,
  Truck,
  ShieldCheck,
  ShoppingBag,
  X
} from 'lucide-react-native';
import { useTheme } from '../hooks/useTheme';

export interface WearableProduct {
  id: string;
  name: string;
  subtitle: string;
  badge: string;
  priceUsd: string;
  priceInr: string;
  accent: string;
  icon: 'watch' | 'bp' | 'bundle' | 'glucose';
  popular?: boolean;
  highlights: string[];
}

export const WEARABLE_PRODUCTS: WearableProduct[] = [
  {
    id: 'kg-watch-pro',
    name: 'KinGuardian Senior Health Watch',
    subtitle: '24/7 Heart Rate, SpO2, Fall Detection & One-Tap SOS',
    badge: 'BESTSELLER',
    priceUsd: '$149',
    priceInr: '₹12,499',
    accent: '#007aff',
    icon: 'watch',
    highlights: [
      'Automatic fall detection + 1-tap SOS alert to family',
      '7-day battery life with large senior-friendly display',
      'Pre-paired with Google Health Connect & WhatsApp alerts'
    ]
  },
  {
    id: 'kg-bundle-duo',
    name: 'Complete Parent Care Bundle',
    subtitle: 'Health Watch + Wireless Omron-Grade Upper-Arm BP Cuff',
    badge: 'MOST POPULAR',
    priceUsd: '$239',
    priceInr: '₹19,999',
    accent: '#16a34a',
    icon: 'bundle',
    popular: true,
    highlights: [
      'Includes Senior Health Watch + Wireless Bluetooth BP Monitor',
      'Pre-configured before shipping — zero setup hassle in India',
      'Save $29 + Free express doorstep delivery across India'
    ]
  },
  {
    id: 'kg-bp-cuff',
    name: 'Wireless Clinical BP Monitor',
    subtitle: 'One-Piece Tubeless Upper-Arm Cuff with Instant Family Sync',
    badge: 'CLINICAL GRADE',
    priceUsd: '$119',
    priceInr: '₹9,999',
    accent: '#dc2626',
    icon: 'bp',
    highlights: [
      'Hospital-grade oscillometric systolic & diastolic accuracy',
      'Single-button start designed for arthritic or elderly hands',
      'Auto-syncs morning & evening BP trends to NRI dashboard'
    ]
  },
  {
    id: 'kg-glucose-kit',
    name: 'Smart Glucose & Vitals Starter Kit',
    subtitle: 'Continuous & Fasting Glycemic Sync for Diabetic Care',
    badge: 'DIABETES CARE',
    priceUsd: '$169',
    priceInr: '₹13,999',
    accent: '#8b5cf6',
    icon: 'glucose',
    highlights: [
      'Tracks fasting & post-meal sugar spikes automatically',
      'WhatsApp meal & Metformin timing reminders included',
      'Exports 30-day glycemic PDF for Indian physicians'
    ]
  }
];

interface WearableStoreSectionProps {
  onViewAllPress?: () => void;
}

export const WearableStoreSection: React.FC<WearableStoreSectionProps> = ({ onViewAllPress }) => {
  const { isDark, colors } = useTheme();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;

  const [selectedProduct, setSelectedProduct] = useState<WearableProduct | null>(null);
  const [parentName, setParentName] = useState('');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [orderConfirmedId, setOrderConfirmedId] = useState<string | null>(null);

  const renderIcon = (type: WearableProduct['icon'], color: string) => {
    switch (type) {
      case 'watch':
        return <Watch size={24} color={color} />;
      case 'bp':
        return <HeartPulse size={24} color={color} />;
      case 'bundle':
        return <Package size={24} color={color} />;
      case 'glucose':
        return <Activity size={24} color={color} />;
    }
  };

  const handleOpenOrder = (product: WearableProduct) => {
    setSelectedProduct(product);
    setOrderConfirmedId(null);
  };

  const handlePlaceOrder = () => {
    if (!parentName.trim() || !city.trim() || !phone.trim()) return;
    const id = `KG-DEV-${Math.floor(100000 + Math.random() * 900000)}`;
    setOrderConfirmedId(id);
  };

  return (
    <View
      style={{
        width: '100%',
        paddingVertical: isMobile ? 48 : 72,
        paddingHorizontal: isMobile ? 16 : 36,
        backgroundColor: isDark ? '#0a101d' : '#f8fafc',
        borderTopWidth: 1,
        borderBottomWidth: 1,
        borderColor: colors.borderSubtle
      }}
    >
      <View style={{ width: '100%', maxWidth: 1280, alignSelf: 'center' }}>
        {/* Header */}
        <View style={{ alignItems: 'center', marginBottom: isMobile ? 28 : 44 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 14,
              paddingVertical: 6,
              borderRadius: 999,
              backgroundColor: isDark ? 'rgba(0, 122, 255, 0.15)' : '#eff6ff',
              borderWidth: 1,
              borderColor: isDark ? 'rgba(0, 122, 255, 0.35)' : '#bfdbfe',
              marginBottom: 14
            }}
          >
            <ShoppingBag size={14} color="#007aff" />
            <Text
              style={{
                fontSize: 11.5,
                fontWeight: '800',
                color: '#007aff',
                letterSpacing: 1,
                textTransform: 'uppercase'
              }}
            >
              KinGuardian Hardware Store
            </Text>
          </View>

          <Text
            style={{
              fontSize: isMobile ? 26 : 36,
              fontWeight: '900',
              color: colors.text,
              textAlign: 'center',
              letterSpacing: -0.7,
              maxWidth: 780
            }}
          >
            Pre-Configured Wearable Devices, Delivered to Your Parents in India.
          </Text>
          <Text
            style={{
              fontSize: isMobile ? 14 : 16,
              color: colors.textSecondary,
              textAlign: 'center',
              maxWidth: 680,
              marginTop: 12,
              lineHeight: 24
            }}
          >
            Already have an Apple Watch, Garmin, or Fitbit? Connect it free. Need senior-ready
            hardware? Order our pre-paired devices and we ship them straight to your parents’ home
            in India — ready out of the box.
          </Text>

          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'center',
              gap: 16,
              marginTop: 18
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Truck size={15} color="#16a34a" />
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.textSecondary }}>
                Free Delivery Across India
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <ShieldCheck size={15} color="#007aff" />
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.textSecondary }}>
                1-Year Replacement Warranty
              </Text>
            </View>
          </View>
        </View>

        {/* Product Grid */}
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: 20
          }}
        >
          {WEARABLE_PRODUCTS.map((product) => (
            <View
              key={product.id}
              style={{
                width: isMobile ? '100%' : '48%',
                minWidth: isMobile ? '100%' : 300,
                maxWidth: isMobile ? '100%' : 580,
                backgroundColor: colors.card,
                borderRadius: 22,
                padding: isMobile ? 20 : 26,
                borderWidth: product.popular ? 2 : 1,
                borderColor: product.popular ? product.accent : colors.border,
                shadowColor: product.popular ? product.accent : '#000',
                shadowOpacity: product.popular ? 0.16 : 0.05,
                shadowRadius: 16,
                justifyContent: 'space-between'
              }}
            >
              <View>
                {/* Top row: Icon + Badge */}
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 16
                  }}
                >
                  <View
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 14,
                      backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    {renderIcon(product.icon, product.accent)}
                  </View>

                  <View
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                      borderRadius: 999,
                      backgroundColor: isDark ? 'rgba(0, 122, 255, 0.15)' : '#eff6ff'
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 10.5,
                        fontWeight: '800',
                        color: product.accent,
                        letterSpacing: 0.6
                      }}
                    >
                      {product.badge}
                    </Text>
                  </View>
                </View>

                <Text style={{ fontSize: 20, fontWeight: '900', color: colors.text }}>
                  {product.name}
                </Text>
                <Text
                  style={{
                    fontSize: 13.5,
                    color: colors.textSecondary,
                    marginTop: 6,
                    lineHeight: 20
                  }}
                >
                  {product.subtitle}
                </Text>

                {/* Price */}
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'baseline',
                    gap: 10,
                    marginTop: 16,
                    marginBottom: 16
                  }}
                >
                  <Text style={{ fontSize: 32, fontWeight: '900', color: colors.text }}>
                    {product.priceUsd}
                  </Text>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: colors.textMuted }}>
                    ({product.priceInr} in India)
                  </Text>
                </View>

                {/* Highlights */}
                <View style={{ gap: 8, marginBottom: 22 }}>
                  {product.highlights.map((item, idx) => (
                    <View
                      key={idx}
                      style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}
                    >
                      <CheckCircle2 size={16} color={product.accent} style={{ marginTop: 2 }} />
                      <Text
                        style={{
                          fontSize: 13,
                          color: colors.textSecondary,
                          flex: 1,
                          lineHeight: 19
                        }}
                      >
                        {item}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>

              <TouchableOpacity
                onPress={() => handleOpenOrder(product)}
                activeOpacity={0.88}
                style={{
                  backgroundColor: product.popular ? product.accent : '#007aff',
                  paddingVertical: 13,
                  borderRadius: 12,
                  alignItems: 'center',
                  flexDirection: 'row',
                  justifyContent: 'center',
                  gap: 8
                }}
              >
                <ShoppingBag size={16} color="#ffffff" />
                <Text style={{ fontSize: 14, fontWeight: '800', color: '#ffffff' }}>
                  Order for Parents in India
                </Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>

        {onViewAllPress && (
          <View style={{ alignItems: 'center', marginTop: 28 }}>
            <TouchableOpacity
              onPress={onViewAllPress}
              style={{
                paddingHorizontal: 22,
                paddingVertical: 11,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.card
              }}
            >
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#007aff' }}>
                Open Full Wearable Devices Store &rarr;
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Order / Pre-Order Modal */}
      <Modal
        visible={!!selectedProduct}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedProduct(null)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.6)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 20
          }}
        >
          <View
            style={{
              width: '100%',
              maxWidth: 460,
              backgroundColor: colors.card,
              borderRadius: 24,
              padding: 24,
              borderWidth: 1,
              borderColor: colors.border
            }}
          >
            <ScrollView showsVerticalScrollIndicator={false}>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 14
                }}
              >
                <Text style={{ fontSize: 18, fontWeight: '900', color: colors.text }}>
                  {orderConfirmedId ? 'Order Request Received!' : 'Order Wearable Device'}
                </Text>
                <TouchableOpacity
                  onPress={() => setSelectedProduct(null)}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#f1f5f9',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                >
                  <X size={16} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              {selectedProduct && !orderConfirmedId && (
                <View style={{ gap: 14 }}>
                  <View
                    style={{
                      padding: 14,
                      borderRadius: 14,
                      backgroundColor: isDark ? 'rgba(0,122,255,0.12)' : '#eff6ff',
                      borderWidth: 1,
                      borderColor: isDark ? 'rgba(0,122,255,0.3)' : '#bfdbfe'
                    }}
                  >
                    <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>
                      {selectedProduct.name}
                    </Text>
                    <Text
                      style={{ fontSize: 13, fontWeight: '700', color: '#007aff', marginTop: 4 }}
                    >
                      {selectedProduct.priceUsd} ({selectedProduct.priceInr}) · Pre-paired & Free
                      India Shipping
                    </Text>
                  </View>

                  <View>
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: colors.textSecondary,
                        marginBottom: 6
                      }}
                    >
                      Parent / Recipient Name
                    </Text>
                    <TextInput
                      value={parentName}
                      onChangeText={setParentName}
                      placeholder="e.g. Rajesh Sharma"
                      placeholderTextColor={colors.textMuted}
                      style={{
                        borderWidth: 1,
                        borderColor: colors.border,
                        borderRadius: 12,
                        paddingHorizontal: 14,
                        paddingVertical: 11,
                        fontSize: 14,
                        color: colors.text,
                        backgroundColor: isDark ? '#0f172a' : '#f8fafc'
                      }}
                    />
                  </View>

                  <View>
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: colors.textSecondary,
                        marginBottom: 6
                      }}
                    >
                      Delivery City in India
                    </Text>
                    <TextInput
                      value={city}
                      onChangeText={setCity}
                      placeholder="e.g. Chennai, Pune, Mumbai, Bengaluru"
                      placeholderTextColor={colors.textMuted}
                      style={{
                        borderWidth: 1,
                        borderColor: colors.border,
                        borderRadius: 12,
                        paddingHorizontal: 14,
                        paddingVertical: 11,
                        fontSize: 14,
                        color: colors.text,
                        backgroundColor: isDark ? '#0f172a' : '#f8fafc'
                      }}
                    />
                  </View>

                  <View>
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: colors.textSecondary,
                        marginBottom: 6
                      }}
                    >
                      WhatsApp / Contact Number
                    </Text>
                    <TextInput
                      value={phone}
                      onChangeText={setPhone}
                      placeholder="+91 98XXX XXXXX"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="phone-pad"
                      style={{
                        borderWidth: 1,
                        borderColor: colors.border,
                        borderRadius: 12,
                        paddingHorizontal: 14,
                        paddingVertical: 11,
                        fontSize: 14,
                        color: colors.text,
                        backgroundColor: isDark ? '#0f172a' : '#f8fafc'
                      }}
                    />
                  </View>

                  <TouchableOpacity
                    onPress={handlePlaceOrder}
                    disabled={!parentName.trim() || !city.trim() || !phone.trim()}
                    style={{
                      marginTop: 6,
                      backgroundColor:
                        !parentName.trim() || !city.trim() || !phone.trim() ? '#94a3b8' : '#007aff',
                      paddingVertical: 14,
                      borderRadius: 12,
                      alignItems: 'center'
                    }}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '800', color: '#ffffff' }}>
                      Confirm Device Order
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {selectedProduct && orderConfirmedId && (
                <View style={{ alignItems: 'center', paddingVertical: 12, gap: 12 }}>
                  <View
                    style={{
                      width: 56,
                      height: 56,
                      borderRadius: 28,
                      backgroundColor: '#dcfce7',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    <CheckCircle2 size={30} color="#16a34a" />
                  </View>
                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: '800',
                      color: colors.text,
                      textAlign: 'center'
                    }}
                  >
                    {selectedProduct.name} Reserved!
                  </Text>
                  <Text
                    style={{
                      fontSize: 13,
                      color: colors.textSecondary,
                      textAlign: 'center',
                      lineHeight: 20
                    }}
                  >
                    Order ID: {orderConfirmedId}
                    {'\n'}
                    Our India Care Concierge will pre-configure the device for {parentName} in{' '}
                    {city} and send tracking details on {phone}.
                  </Text>
                  <TouchableOpacity
                    onPress={() => setSelectedProduct(null)}
                    style={{
                      marginTop: 8,
                      backgroundColor: '#007aff',
                      paddingHorizontal: 28,
                      paddingVertical: 12,
                      borderRadius: 12
                    }}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '800', color: '#ffffff' }}>Done</Text>
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};
