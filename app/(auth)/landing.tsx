import { useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Image, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { KinGuardianLogo } from '../../src/components/KinGuardianLogo';
import { navigateToApp } from '../../src/utils/domainConfig';
import Svg, { Path, Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import {
  Sparkles,
  ArrowRight,
  Star,
  MessageCircle,
  Zap,
  Watch,
  Users,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Sun,
  Moon,
  Activity,
  CheckCircle2,
  FileText,
  Check,
  Stethoscope,
  Menu,
  X
} from 'lucide-react-native';
import { useTheme } from '../../src/hooks/useTheme';
import { WearableStoreSection } from '../../src/components/WearableStoreSection';

const founderImage = require('../../assets/founder-kalyan.jpg');
const teamPranjalImage = require('../../assets/team-pranjal.jpg');

export default function LandingScreen() {
  const router = useRouter();
  const { isDark, toggleTheme, colors } = useTheme();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const isTablet = width >= 768 && width < 1024;
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [activeTab, setActiveTab] = useState<'telemetry' | 'whatsapp' | 'sos' | 'doctor'>(
    'telemetry'
  );
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('annual');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const openSampleSummaryPdf = () => {
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const sampleHtml = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>KinGuardian Sample Doctor Summary</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;max-width:740px;margin:36px auto;padding:24px;color:#0f172a;line-height:1.6}
.badge{display:inline-block;background:#eff6ff;color:#007aff;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700}
.card{border:1px solid #e2e8f0;border-radius:14px;padding:18px;margin-top:16px}
h1{font-size:24px;margin:8px 0 4px}h2{font-size:14px;text-transform:uppercase;color:#64748b;letter-spacing:.05em}</style></head>
<body>
<span class="badge">HL7 FHIR R4 • KinGuardian Clinical Handout</span>
<h1>Doctor Summary — Father (68y)</h1>
<p>Chennai, India • Apollo Cardiology Clinic • Family Coordinator</p>
<div class="card"><h2>Recent Vitals (30-Day Telemetry)</h2><p><strong>Blood Pressure:</strong> 138/88 mmHg (7-day avg: 134/84 mmHg)<br/><strong>Resting Heart Rate:</strong> 72 bpm • <strong>Fasting Glucose:</strong> 98 mg/dL<br/><strong>Activity Trend:</strong> Midday steps 3,840/day (-18% during 38°C afternoon heat)</p></div>
<div class="card"><h2>Current Medications</h2><ul><li>Amlodipine 5mg — Daily Morning (98% adherence)</li><li>Atorvastatin 20mg — Daily Evening (94% adherence)</li></ul></div>
<div class="card"><h2>Questions for Physician</h2><ol><li>Should afternoon hydration or diuretic timing be adjusted on days above 38°C?</li><li>Does the mild evening BP elevation warrant keeping current Amlodipine 5mg dose?</li></ol></div>
</body></html>`;
      const blob = new Blob([sampleHtml], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'KinGuardian-Sample-Doctor-Summary.html';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    navigateToApp(router, '/(auth)/sign-up', { selectedPlan: 'Family Shield' });
  };

  const stats = [
    {
      icon: Users,
      value: '24/7',
      label: 'Cross-Border Family Sync',
      sublabel: 'USA • UK • Canada • UAE • Singapore ↔ India',
      accent: '#007aff',
      bg: isDark ? 'rgba(0, 122, 255, 0.15)' : '#eff6ff'
    },
    {
      icon: Zap,
      value: '108 + Family',
      label: 'Instant SOS Escalation',
      sublabel: 'Local emergency routing + family call tree',
      accent: '#dc2626',
      bg: isDark ? 'rgba(220, 38, 38, 0.15)' : '#fef2f2'
    },
    {
      icon: ShieldCheck,
      value: 'AES-256',
      label: 'Encrypted Health Vault',
      sublabel: 'HL7 FHIR R4 clinical data standards',
      accent: '#16a34a',
      bg: isDark ? 'rgba(22, 163, 74, 0.15)' : '#f0fdf4'
    },
    {
      icon: Star,
      value: '14-Day',
      label: 'Free Family Trial',
      sublabel: 'Zero hardware lock-in • Cancel anytime',
      accent: '#f59e0b',
      bg: isDark ? 'rgba(245, 158, 11, 0.15)' : '#fffbeb'
    }
  ];

  const brandLogos = [
    'HL7 FHIR R4',
    'OPEN WEARABLES',
    'APPLE HEALTH',
    'HEALTH CONNECT',
    'GARMIN',
    'OMRON BP',
    'SARVAM AI',
    'GEMINI AI',
    'WHATSAPP CLOUD'
  ];

  const bentoFeatures = [
    {
      title: 'WhatsApp Native Daily Loop',
      tag: 'Zero Learning Curve',
      desc: 'Elderly parents never need to open an app. Every morning at 7:30 AM IST, verified vitals and medicine check-ins arrive directly inside your family WhatsApp group.',
      icon: MessageCircle,
      accent: '#16a34a',
      highlight: 'Parents just reply "Done" to take medicines'
    },
    {
      title: 'Continuous Wearable Ingestion',
      tag: 'Passive Background Sync',
      desc: 'Syncs heart rate, blood pressure, ECG, and sleep from Apple Watch, Garmin, Omron, and Fitbit with zero manual entry required from your parents.',
      icon: Watch,
      accent: '#007aff',
      highlight: 'Background polling every 15 minutes'
    },
    {
      title: 'Gemini Clinical AI Triage',
      tag: 'Instant Translation',
      desc: 'Complex biometric trends and lab values are automatically summarized into clear, non-alarmist health explanations for overseas daughters and sons.',
      icon: Sparkles,
      accent: '#9333ea',
      highlight: 'Detects silent hypertension trends early'
    },
    {
      title: 'Pan-India SOS Escalation',
      tag: 'Instant Local Routing',
      desc: 'Sudden fall or critical spike alerts family coordinators worldwide while preparing local emergency 108 & caregiver dispatch details with GPS coordinates in India.',
      icon: Zap,
      accent: '#dc2626',
      highlight: '108 emergency + local caregiver call tree'
    }
  ];

  const pricingPlans = [
    {
      name: 'Essential Care',
      tagline: 'Proactive wearable monitoring for a single parent',
      monthlyPrice: '$19',
      annualPrice: '$15',
      inr: 'approx. ₹1,550/mo',
      popular: false,
      features: [
        '1 Parent Profile Monitored',
        'Continuous Wearable Vitals Sync',
        'Daily Morning WhatsApp Digest',
        'Automated Medication Reminders',
        'Real-Time Anomaly & SOS Alerts',
        'Standard Email & Chat Support'
      ]
    },
    {
      name: 'Family Shield',
      tagline: 'Complete clinical protection for both parents with Gemini AI',
      monthlyPrice: '$39',
      annualPrice: '$31',
      inr: 'approx. ₹3,200/mo',
      popular: true,
      features: [
        'Both Parents Supported (Mom & Dad)',
        'All Essential Features Included',
        'AI Clinical Translation (Gemini 2.5)',
        '1-Click Doctor PDF Briefs (Apollo/Max)',
        'Unlimited Family Group WhatsApp Sync',
        'Priority 24/7 Caregiver Alert Support',
        'Longitudinal Health Trend Analytics'
      ]
    },
    {
      name: 'Concierge NRI',
      tagline: 'Dedicated human care concierge team on the ground in India',
      monthlyPrice: '$89',
      annualPrice: '$71',
      inr: 'approx. ₹7,300/mo',
      popular: false,
      features: [
        'All Family Shield Features',
        'Dedicated Care Manager in India',
        'Monthly At-Home Phlebotomist Lab Tests',
        'Doctor In-Person Appointment Accompaniment',
        'Emergency Ambulance Coordination On-Call',
        'Direct WhatsApp Line to Care Doctor'
      ]
    }
  ];

  const steps = [
    {
      step: '01',
      title: 'Connect Existing Wearable',
      desc: 'Pair Apple Watch, Garmin, Omron BP monitor, or Google Health Connect in under 2 minutes.',
      icon: Watch,
      badge: 'Zero Hardware Lock-In'
    },
    {
      step: '02',
      title: 'Invite WhatsApp Care Bot',
      desc: 'Add parents in India and siblings abroad to the verified KinGuardian Bot loop. Parents never need a new app.',
      icon: MessageCircle,
      badge: '100% WhatsApp Ready'
    },
    {
      step: '03',
      title: 'Enjoy 24/7 Peace of Mind',
      desc: 'Wake up to verified daily morning telemetry, Gemini AI triage, and automated 24/7 emergency dispatch protection.',
      icon: ShieldCheck,
      badge: 'Instant Local SOS'
    }
  ];

  const reviews = [
    {
      quote:
        'Being in Seattle with aging parents in Delhi was constant low-grade dread. KinGuardian changed everything. Every morning I see my father’s BP and morning walk count before my first standup.',
      author: 'Priya Sundaram',
      role: 'Staff Engineer • Seattle, WA',
      parent: 'Father (74y), New Delhi',
      rating: 5
    },
    {
      quote:
        'My mother’s cardiologist in Bangalore specifically praised the 30-day vitals PDF. It showed her blood pressure dipping abnormally at night, which led to a medication tweak before any stroke risk occurred.',
      author: 'Dr. Amit V. Kulkarni',
      role: 'Consultant Physician • London, UK',
      parent: 'Mother (71y), Bangalore',
      rating: 5
    },
    {
      quote:
        'The WhatsApp integration is genius. My 82-year-old father never opens apps, but he taps WhatsApp all day. He simply replies "Done" to the morning pill reminder.',
      author: 'Rohan Mehra',
      role: 'Finance VP • Singapore',
      parent: 'Parents (82y & 78y), Mumbai',
      rating: 5
    }
  ];

  const faqs = [
    {
      q: 'Which wearables and BP monitors are compatible?',
      a: 'KinGuardian integrates directly with Apple Watch (Series 4+), Garmin (Venu, Forerunner, Vivoactive), Fitbit, Samsung Galaxy Watch, Noise, Boat, and Bluetooth-enabled Omron BP cuffs (HEM-7156T, Evolv). You can also sync via Google Health Connect.'
    },
    {
      q: 'How does the emergency SOS ambulance escalation work?',
      a: 'If a critical event occurs (e.g. extreme vitals threshold or SOS trigger), our cloud engine initiates an automated multi-channel protocol: automated phone calls to family coordinators worldwide, simultaneous alerts to local emergency contacts in India, and dispatch routing to the nearest accredited emergency ambulance partner.'
    },
    {
      q: 'How is our family medical data secured?',
      a: 'All telemetry packets and medical data are encrypted in transit and at rest using enterprise-grade AES-256 and TLS 1.3 encryption with strict patient privacy protections and granular parental consent controls.'
    },
    {
      q: 'Can our family doctor in India access these records?',
      a: 'Yes. With one tap, you can generate a clinically structured PDF health report designed specifically for Indian physicians and cardiologists, detailing BP variance, resting heart rate curves, and medication adherence logs.'
    }
  ];

  return (
    <View style={{ flex: 1, width: '100%', minHeight: '100%', backgroundColor: colors.background }}>
      {/* Top Executive Announcement Bar */}
      <View
        style={{
          width: '100%',
          backgroundColor: '#091326',
          borderBottomWidth: 1,
          borderBottomColor: 'rgba(59, 130, 246, 0.25)',
          paddingVertical: 8,
          paddingHorizontal: isMobile ? 12 : 32,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          flexWrap: 'wrap'
        }}
      >
        <Text
          style={{
            fontSize: 11.5,
            fontWeight: '700',
            color: '#cbd5e1',
            letterSpacing: 0.3,
            textAlign: 'center'
          }}
        >
          HL7 FHIR R4 Interoperable • DPDP Rules Aligned • 24/7 Cross-Border Elder Care
        </Text>
        <TouchableOpacity onPress={() => router.push('/(auth)/security')}>
          <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#60a5fa' }}>
            Security Architecture →
          </Text>
        </TouchableOpacity>
      </View>

      {/* 1. Header (Floating Modern Glass Navbar) */}
      <View
        style={{
          width: '100%',
          backgroundColor: isDark ? 'rgba(9, 13, 22, 0.95)' : 'rgba(255, 255, 255, 0.95)',
          borderBottomWidth: 1,
          borderBottomColor: colors.borderSubtle,
          position: 'sticky' as any,
          top: 0,
          zIndex: 100
        }}
      >
        <View
          style={{
            width: '100%',
            alignSelf: 'center',
            paddingHorizontal: isMobile ? 16 : isTablet ? 32 : 56,
            paddingVertical: isMobile ? 12 : 16,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          {/* Logo */}
          <TouchableOpacity
            onPress={() => router.replace('/(auth)/landing')}
            activeOpacity={0.9}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
          >
            <KinGuardianLogo size={38} borderRadius={11} />
            <View>
              <Text
                style={{
                  fontSize: 20,
                  fontWeight: '900',
                  color: colors.text,
                  letterSpacing: -0.6
                }}
              >
                KinGuardian
              </Text>
              <Text
                style={{
                  fontSize: 10,
                  fontWeight: '700',
                  color: '#007aff',
                  letterSpacing: 0.5,
                  textTransform: 'uppercase'
                }}
              >
                NRI Elder Care Platform
              </Text>
            </View>
          </TouchableOpacity>

          {/* Navigation Links (Desktop/Tablet Only) */}
          {!isMobile && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 24 }}>
              <TouchableOpacity onPress={() => router.push('/(auth)/features')}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.textSecondary }}>
                  Capabilities
                </Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => router.push('/(auth)/devices')}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.textSecondary }}>
                  Wearables
                </Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => router.push('/(auth)/pricing')}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.textSecondary }}>
                  Pricing
                </Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => router.push('/(auth)/security')}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.textSecondary }}>
                  Security
                </Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => router.push('/(auth)/about')}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.textSecondary }}>
                  About Us
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Right Action Buttons + Theme Toggle */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: isMobile ? 8 : 10 }}>
            {/* Theme Toggle Button */}
            <TouchableOpacity
              onPress={toggleTheme}
              activeOpacity={0.8}
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: isDark ? colors.card : colors.cardSecondary,
                alignItems: 'center',
                justifyContent: 'center'
              }}
              accessibilityLabel="Toggle Dark/Light Mode"
            >
              {isDark ? <Sun size={17} color="#fbbf24" /> : <Moon size={17} color="#64748b" />}
            </TouchableOpacity>

            {!isMobile && (
              <TouchableOpacity
                onPress={() => navigateToApp(router, '/(auth)/sign-in')}
                activeOpacity={0.8}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 8.5,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: isDark ? colors.card : '#ffffff'
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Sign In</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={() => navigateToApp(router, '/(auth)/sign-up')}
              activeOpacity={0.88}
              style={{
                paddingHorizontal: isMobile ? 12 : 18,
                paddingVertical: 9,
                borderRadius: 10,
                backgroundColor: '#007aff',
                shadowColor: '#007aff',
                shadowOpacity: 0.35,
                shadowRadius: 8
              }}
            >
              <Text style={{ fontSize: isMobile ? 12 : 13, fontWeight: '800', color: '#ffffff' }}>
                {isMobile ? 'Free Trial' : 'Start Free Trial'}
              </Text>
            </TouchableOpacity>

            {isMobile && (
              <TouchableOpacity
                onPress={() => setMobileMenuOpen((prev) => !prev)}
                activeOpacity={0.8}
                accessibilityLabel="Toggle Navigation Menu"
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: isDark ? colors.card : colors.cardSecondary,
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                {mobileMenuOpen ? (
                  <X size={19} color={colors.text} />
                ) : (
                  <Menu size={19} color={colors.text} />
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Mobile Navigation Drawer */}
        {isMobile && mobileMenuOpen && (
          <View
            style={{
              width: '100%',
              backgroundColor: isDark ? '#0b1220' : '#ffffff',
              borderTopWidth: 1,
              borderTopColor: colors.borderSubtle,
              paddingHorizontal: 16,
              paddingVertical: 14,
              gap: 6
            }}
          >
            {[
              { label: 'Capabilities', route: '/(auth)/features' },
              { label: 'Wearables Store', route: '/(auth)/devices' },
              { label: 'Pricing', route: '/(auth)/pricing' },
              { label: 'Security', route: '/(auth)/security' },
              { label: 'About Us', route: '/(auth)/about' }
            ].map((navItem) => (
              <TouchableOpacity
                key={navItem.route}
                onPress={() => {
                  setMobileMenuOpen(false);
                  router.push(navItem.route as any);
                }}
                activeOpacity={0.75}
                style={{
                  paddingVertical: 12,
                  paddingHorizontal: 12,
                  borderRadius: 10,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc'
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>
                  {navItem.label}
                </Text>
                <ArrowRight size={15} color="#007aff" />
              </TouchableOpacity>
            ))}

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              <TouchableOpacity
                onPress={() => {
                  setMobileMenuOpen(false);
                  navigateToApp(router, '/(auth)/sign-in');
                }}
                style={{
                  flex: 1,
                  paddingVertical: 12,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: colors.border,
                  alignItems: 'center',
                  backgroundColor: isDark ? colors.card : '#ffffff'
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>Sign In</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setMobileMenuOpen(false);
                  navigateToApp(router, '/(auth)/sign-up');
                }}
                style={{
                  flex: 1,
                  paddingVertical: 12,
                  borderRadius: 10,
                  backgroundColor: '#007aff',
                  alignItems: 'center'
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '800', color: '#ffffff' }}>
                  Start Free Trial
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>

      {/* Main Content Area */}
      <ScrollView
        style={{ flex: 1, width: '100%' }}
        contentContainerStyle={{ width: '100%', flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
      >
        {/* 2. Hero Section (Centered High-Impact Marketing Layout) */}
        <View
          style={{
            width: '100%',
            backgroundColor: isDark ? '#080c14' : '#fafcff',
            borderBottomWidth: 1,
            borderBottomColor: colors.borderSubtle,
            paddingTop: isMobile ? 36 : 56,
            paddingBottom: isMobile ? 48 : 72,
            position: 'relative',
            overflow: 'hidden'
          }}
        >
          {/* Subtle Ambient Radial Lighting */}
          <View
            style={{
              position: 'absolute',
              top: -80,
              left: 0,
              right: 0,
              width: '100%',
              height: 520,
              alignItems: 'center',
              opacity: isDark ? 0.24 : 0.1,
              pointerEvents: 'none'
            }}
          >
            <Svg width="100%" height="520" viewBox="0 0 1200 520" preserveAspectRatio="none">
              <Defs>
                <LinearGradient id="heroGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                  <Stop offset="0%" stopColor="#007aff" stopOpacity="0.9" />
                  <Stop offset="50%" stopColor="#38bdf8" stopOpacity="0.45" />
                  <Stop offset="100%" stopColor="#6366f1" stopOpacity="0" />
                </LinearGradient>
              </Defs>
              <Circle cx="600" cy="210" r="420" fill="url(#heroGradient)" />
            </Svg>
          </View>

          {/* Centered Hero Header */}
          <View
            style={{
              width: '100%',
              alignSelf: 'center',
              paddingHorizontal: isMobile ? 16 : isTablet ? 32 : 56,
              alignItems: 'center'
            }}
          >
            {/* Pill Badge */}
            <View
              style={{
                backgroundColor: isDark ? 'rgba(0, 122, 255, 0.12)' : '#eff6ff',
                borderColor: isDark ? 'rgba(0, 122, 255, 0.35)' : '#bfdbfe',
                borderWidth: 1,
                paddingHorizontal: 16,
                paddingVertical: 7,
                borderRadius: 9999,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                marginBottom: 22
              }}
            >
              <Sparkles size={15} color="#007aff" />
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: '800',
                  color: '#007aff',
                  letterSpacing: 0.3
                }}
              >
                TELEMETRY ENGINE 2.0 • FOR OVERSEAS INDIAN FAMILIES
              </Text>
            </View>

            {/* Big Headline */}
            <Text
              style={{
                fontSize: isMobile ? 36 : isTablet ? 48 : 60,
                fontWeight: '900',
                color: colors.text,
                lineHeight: isMobile ? 44 : isTablet ? 56 : 68,
                textAlign: 'center',
                letterSpacing: isMobile ? -1 : -2
              }}
            >
              Care for your parents in India.{'\n'}
              <Text style={{ color: '#007aff' }}>From 8,000 miles away.</Text>
            </Text>

            {/* Subtitle */}
            <Text
              style={{
                fontSize: isMobile ? 15.5 : 19,
                color: colors.textSecondary,
                marginTop: 16,
                lineHeight: isMobile ? 24 : 30,
                textAlign: 'center',
                maxWidth: 820
              }}
            >
              Continuous wearable telemetry, automated morning WhatsApp check-ins, and instant
              emergency SOS escalation. No app for parents to learn. Pure peace of mind for you.
            </Text>

            {/* Dual Action Buttons */}
            <View
              style={{
                marginTop: 32,
                flexDirection: isMobile ? 'column' : 'row',
                alignItems: 'center',
                width: isMobile ? '100%' : 'auto',
                justifyContent: 'center',
                gap: 14
              }}
            >
              <TouchableOpacity
                onPress={() => navigateToApp(router, '/(auth)/sign-up')}
                activeOpacity={0.88}
                style={{
                  backgroundColor: '#007aff',
                  paddingVertical: 15,
                  paddingHorizontal: isMobile ? 24 : 38,
                  borderRadius: 12,
                  width: isMobile ? '100%' : 'auto',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                  shadowColor: '#007aff',
                  shadowOpacity: 0.4,
                  shadowRadius: 16
                }}
              >
                <Text style={{ fontSize: 16, fontWeight: '800', color: '#ffffff' }}>
                  Start 14-Day Free Trial
                </Text>
                <ArrowRight size={18} color="#ffffff" />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => router.push('/(auth)/welcome')}
                activeOpacity={0.85}
                style={{
                  paddingVertical: 14,
                  paddingHorizontal: isMobile ? 24 : 26,
                  borderRadius: 12,
                  width: isMobile ? '100%' : 'auto',
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: isDark ? colors.card : '#ffffff',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8
                }}
              >
                <Activity size={18} color="#007aff" />
                <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>
                  Explore Interactive Tour
                </Text>
              </TouchableOpacity>
            </View>

            {/* Executive Trust Bar */}
            <View
              style={{
                marginTop: 24,
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'center',
                alignItems: 'center',
                gap: isMobile ? 12 : 28
              }}
            >
              {[
                'HL7 FHIR R4 Aligned',
                'AES-256 Encrypted Health Vault',
                '5-Min WhatsApp Setup • Zero App for Parents'
              ].map((item, idx) => (
                <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <CheckCircle2 size={14} color="#16a34a" />
                  <Text
                    style={{
                      fontSize: 12.5,
                      fontWeight: '700',
                      color: colors.textSecondary
                    }}
                  >
                    {item}
                  </Text>
                </View>
              ))}
            </View>
          </View>

          {/* 3. Interactive Product Showcase Mockup (Expansive Full-Width Console) */}
          <View
            style={{
              width: '100%',
              alignSelf: 'center',
              marginTop: isMobile ? 32 : 48,
              paddingHorizontal: isMobile ? 12 : isTablet ? 28 : 48
            }}
          >
            {/* Browser / Console Window Chrome */}
            <View
              style={{
                borderRadius: isMobile ? 16 : 20,
                backgroundColor: colors.card,
                borderWidth: 1,
                borderColor: isDark ? '#1e293b' : '#e2e8f0',
                shadowColor: '#000',
                shadowOpacity: isDark ? 0.5 : 0.1,
                shadowRadius: 30,
                shadowOffset: { width: 0, height: 12 },
                overflow: 'hidden'
              }}
            >
              {/* Top Window Bar with 3 Dots & Navigation Tabs */}
              <View
                style={{
                  backgroundColor: isDark ? '#0f172a' : '#f8fafc',
                  borderBottomWidth: 1,
                  borderBottomColor: colors.borderSubtle,
                  paddingHorizontal: isMobile ? 14 : 18,
                  paddingVertical: 12,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 12
                }}
              >
                {/* Window Dots */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View
                    style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: '#ef4444' }}
                  />
                  <View
                    style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: '#f59e0b' }}
                  />
                  <View
                    style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: '#10b981' }}
                  />
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: colors.textMuted,
                      marginLeft: 8
                    }}
                  >
                    console.kinguardian.space • Family Care OS
                  </Text>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: 999,
                      backgroundColor: isDark ? 'rgba(16, 185, 129, 0.14)' : '#ecfdf5',
                      borderWidth: 1,
                      borderColor: isDark ? 'rgba(16, 185, 129, 0.35)' : '#a7f3d0'
                    }}
                  >
                    <View
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: 3,
                        backgroundColor: '#10b981'
                      }}
                    />
                    <Text style={{ fontSize: 10, fontWeight: '800', color: '#059669' }}>
                      LIVE SYNC
                    </Text>
                  </View>
                </View>

                {/* 4 Interactive Feature Switcher Tabs */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ maxWidth: '100%' }}
                  contentContainerStyle={{
                    flexDirection: 'row',
                    backgroundColor: isDark ? '#1e293b' : '#e2e8f0',
                    borderRadius: 8,
                    padding: 3,
                    gap: 2
                  }}
                >
                  <TouchableOpacity
                    onPress={() => setActiveTab('telemetry')}
                    activeOpacity={0.8}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 6,
                      backgroundColor:
                        activeTab === 'telemetry' ? (isDark ? '#007aff' : '#ffffff') : 'transparent'
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color:
                          activeTab === 'telemetry'
                            ? isDark
                              ? '#ffffff'
                              : '#007aff'
                            : colors.textSecondary
                      }}
                    >
                      Wearable Telemetry
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setActiveTab('whatsapp')}
                    activeOpacity={0.8}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 6,
                      backgroundColor:
                        activeTab === 'whatsapp' ? (isDark ? '#007aff' : '#ffffff') : 'transparent'
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color:
                          activeTab === 'whatsapp'
                            ? isDark
                              ? '#ffffff'
                              : '#007aff'
                            : colors.textSecondary
                      }}
                    >
                      WhatsApp Care Loop
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setActiveTab('sos')}
                    activeOpacity={0.8}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 6,
                      backgroundColor:
                        activeTab === 'sos' ? (isDark ? '#007aff' : '#ffffff') : 'transparent'
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color:
                          activeTab === 'sos'
                            ? isDark
                              ? '#ffffff'
                              : '#007aff'
                            : colors.textSecondary
                      }}
                    >
                      Emergency SOS Escrow
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setActiveTab('doctor')}
                    activeOpacity={0.8}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 6,
                      backgroundColor:
                        activeTab === 'doctor' ? (isDark ? '#007aff' : '#ffffff') : 'transparent'
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color:
                          activeTab === 'doctor'
                            ? isDark
                              ? '#ffffff'
                              : '#007aff'
                            : colors.textSecondary
                      }}
                    >
                      Doctor PDF Export
                    </Text>
                  </TouchableOpacity>
                </ScrollView>
              </View>

              {/* Tab Content Display Area */}
              <View style={{ padding: isMobile ? 16 : 24 }}>
                {activeTab === 'telemetry' && (
                  <View>
                    {/* Patient Bar */}
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingBottom: 16,
                        borderBottomWidth: 1,
                        borderBottomColor: colors.borderSubtle,
                        flexWrap: 'wrap',
                        gap: 12
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                        <View
                          style={{
                            width: 44,
                            height: 44,
                            borderRadius: 12,
                            backgroundColor: '#007aff',
                            alignItems: 'center',
                            justifyContent: 'center'
                          }}
                        >
                          <Text style={{ fontSize: 16, fontWeight: '900', color: '#ffffff' }}>
                            RK
                          </Text>
                        </View>
                        <View>
                          <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>
                            Father (76y)
                          </Text>
                          <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                            Chennai, Tamil Nadu • Connected to Garmin Venu 3 (Battery 96% ⚡)
                          </Text>
                        </View>
                      </View>

                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <View
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 8,
                            backgroundColor: isDark ? 'rgba(22, 163, 74, 0.15)' : '#f0fdf4',
                            borderWidth: 1,
                            borderColor: isDark ? 'rgba(22, 163, 74, 0.3)' : '#bbf7d0'
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '800', color: '#16a34a' }}>
                            ● ALL VITALS IN SAFE ZONE
                          </Text>
                        </View>
                        <Text style={{ fontSize: 11, color: colors.textMuted }}>Synced 2m ago</Text>
                      </View>
                    </View>

                    {/* 4 Live Vitals Cards: Steps, BP, Sleep, HR */}
                    <View
                      style={{
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        gap: isMobile ? 10 : 14,
                        marginTop: 16
                      }}
                    >
                      {/* 1. Steps Card */}
                      <View
                        style={{
                          flex: 1,
                          minWidth: isMobile ? '46%' : 220,
                          padding: isMobile ? 14 : 16,
                          borderRadius: 14,
                          backgroundColor: colors.cardSecondary,
                          borderWidth: 1,
                          borderColor: colors.borderSubtle
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '800',
                            color: colors.textMuted,
                            textTransform: 'uppercase'
                          }}
                        >
                          Daily Steps
                        </Text>
                        <Text
                          style={{
                            fontSize: isMobile ? 22 : 28,
                            fontWeight: '900',
                            color: colors.text,
                            marginTop: 4
                          }}
                        >
                          6,420{' '}
                          <Text
                            style={{ fontSize: 12, fontWeight: '600', color: colors.textMuted }}
                          >
                            Steps
                          </Text>
                        </Text>
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '700',
                            color: '#16a34a',
                            marginTop: 4
                          }}
                        >
                          2.4 km • 80% of Daily Goal
                        </Text>
                      </View>

                      {/* 2. BP Card */}
                      <View
                        style={{
                          flex: 1,
                          minWidth: isMobile ? '46%' : 220,
                          padding: isMobile ? 14 : 16,
                          borderRadius: 14,
                          backgroundColor: colors.cardSecondary,
                          borderWidth: 1,
                          borderColor: colors.borderSubtle
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '800',
                            color: colors.textMuted,
                            textTransform: 'uppercase'
                          }}
                        >
                          Blood Pressure
                        </Text>
                        <Text
                          style={{
                            fontSize: isMobile ? 22 : 28,
                            fontWeight: '900',
                            color: colors.text,
                            marginTop: 4
                          }}
                        >
                          122/80{' '}
                          <Text
                            style={{ fontSize: 12, fontWeight: '600', color: colors.textMuted }}
                          >
                            mmHg
                          </Text>
                        </Text>
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '700',
                            color: '#16a34a',
                            marginTop: 4
                          }}
                        >
                          Optimal Range (Omron Evolv)
                        </Text>
                      </View>

                      {/* 3. Sleep Card */}
                      <View
                        style={{
                          flex: 1,
                          minWidth: isMobile ? '46%' : 220,
                          padding: isMobile ? 14 : 16,
                          borderRadius: 14,
                          backgroundColor: colors.cardSecondary,
                          borderWidth: 1,
                          borderColor: colors.borderSubtle
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '800',
                            color: colors.textMuted,
                            textTransform: 'uppercase'
                          }}
                        >
                          Sleep
                        </Text>
                        <Text
                          style={{
                            fontSize: isMobile ? 22 : 28,
                            fontWeight: '900',
                            color: colors.text,
                            marginTop: 4
                          }}
                        >
                          7h 24m{' '}
                          <Text style={{ fontSize: 12, fontWeight: '700', color: '#16a34a' }}>
                            (92%)
                          </Text>
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 4 }}>
                          Deep: 1h 45m • REM: 1h 50m
                        </Text>
                      </View>

                      {/* 4. Heart Rate (HR) Card */}
                      <View
                        style={{
                          flex: 1,
                          minWidth: isMobile ? '46%' : 220,
                          padding: isMobile ? 14 : 16,
                          borderRadius: 14,
                          backgroundColor: colors.cardSecondary,
                          borderWidth: 1,
                          borderColor: colors.borderSubtle
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '800',
                            color: colors.textMuted,
                            textTransform: 'uppercase'
                          }}
                        >
                          Heart Rate (HR)
                        </Text>
                        <Text
                          style={{
                            fontSize: isMobile ? 22 : 28,
                            fontWeight: '900',
                            color: colors.text,
                            marginTop: 4
                          }}
                        >
                          72{' '}
                          <Text
                            style={{ fontSize: 12, fontWeight: '600', color: colors.textMuted }}
                          >
                            BPM
                          </Text>
                        </Text>
                        <View style={{ height: 18, marginTop: 6, justifyContent: 'center' }}>
                          <Svg width="100%" height="18" viewBox="0 0 140 18">
                            <Path
                              d="M0 9 L35 9 L42 2 L49 16 L56 9 L63 9 L68 5 L73 13 L78 9 L140 9"
                              fill="none"
                              stroke="#007aff"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </Svg>
                        </View>
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: '700',
                            color: '#007aff',
                            marginTop: 4
                          }}
                        >
                          Sinus Rhythm (Resting 64 BPM)
                        </Text>
                      </View>
                    </View>
                  </View>
                )}

                {activeTab === 'whatsapp' && (
                  <View style={{ gap: 14 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between'
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <View
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 10,
                            backgroundColor: '#25D366',
                            alignItems: 'center',
                            justifyContent: 'center'
                          }}
                        >
                          <MessageCircle size={18} color="#ffffff" />
                        </View>
                        <View>
                          <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                            WhatsApp Family Group: "Sharma Family Care Loop"
                          </Text>
                          <Text style={{ fontSize: 11.5, color: colors.textSecondary }}>
                            Priya (Seattle) • Rohan (London) • Papa (Delhi) • KinGuardian Verified
                            Bot
                          </Text>
                        </View>
                      </View>
                      <View
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 6,
                          backgroundColor: '#dcfce7'
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#16a34a' }}>
                          VERIFIED CARE BOT
                        </Text>
                      </View>
                    </View>

                    {/* Chat Bubble 1: Morning Digest */}
                    <View
                      style={{
                        padding: 16,
                        borderRadius: 14,
                        backgroundColor: isDark ? '#14251e' : '#f0fdf4',
                        borderWidth: 1,
                        borderColor: isDark ? '#166534' : '#bbf7d0',
                        maxWidth: 640
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '800',
                          color: '#16a34a',
                          marginBottom: 4
                        }}
                      >
                        KinGuardian Bot • 07:30 AM IST
                      </Text>
                      <Text style={{ fontSize: 13.5, color: colors.text, lineHeight: 22 }}>
                        🌅 <Text style={{ fontWeight: '800' }}>Morning Health Digest:</Text>
                        {'\n'}• Papa woke up at 6:40 AM after 7h 24m restful sleep.{'\n'}• Morning
                        BP checked via Omron:{' '}
                        <Text style={{ fontWeight: '800', color: '#16a34a' }}>
                          122/80 mmHg (Optimal)
                        </Text>
                        .{'\n'}• Morning walk: 2,420 steps in garden. Resting HR: 68 BPM.
                      </Text>
                    </View>

                    {/* Chat Bubble 2: Medicine Confirmation */}
                    <View
                      style={{
                        padding: 14,
                        borderRadius: 14,
                        backgroundColor: isDark ? '#1e293b' : '#f1f5f9',
                        alignSelf: 'flex-start',
                        maxWidth: 480
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '700',
                          color: colors.textMuted,
                          marginBottom: 2
                        }}
                      >
                        Father • 08:15 AM IST
                      </Text>
                      <Text style={{ fontSize: 13.5, color: colors.text }}>
                        "Done beta. Took morning Telmisartan 40mg after breakfast." 👍
                      </Text>
                    </View>
                  </View>
                )}

                {activeTab === 'sos' && (
                  <View style={{ gap: 16 }}>
                    <View
                      style={{
                        padding: 18,
                        borderRadius: 14,
                        backgroundColor: isDark ? '#2e1215' : '#fef2f2',
                        borderWidth: 1,
                        borderColor: '#fecaca',
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 12
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                        <View
                          style={{
                            width: 44,
                            height: 44,
                            borderRadius: 12,
                            backgroundColor: '#dc2626',
                            alignItems: 'center',
                            justifyContent: 'center'
                          }}
                        >
                          <Zap size={22} color="#ffffff" />
                        </View>
                        <View>
                          <Text style={{ fontSize: 16, fontWeight: '800', color: '#b91c1c' }}>
                            Automated Emergency Escalation Protocol (Standby)
                          </Text>
                          <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                            Multi-channel escalation: Overseas Family + Local Indian Contacts +
                            Nearest Private Ambulance
                          </Text>
                        </View>
                      </View>
                      <View
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 4,
                          borderRadius: 6,
                          backgroundColor: '#dc2626'
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#ffffff' }}>
                          24/7 ACTIVE ESCROW
                        </Text>
                      </View>
                    </View>

                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
                      <View
                        style={{
                          flex: 1,
                          minWidth: 240,
                          padding: 14,
                          borderRadius: 12,
                          backgroundColor: colors.cardSecondary,
                          borderWidth: 1,
                          borderColor: colors.borderSubtle
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '800',
                            color: '#dc2626',
                            textTransform: 'uppercase'
                          }}
                        >
                          Tier 1: Overseas IVR Call
                        </Text>
                        <Text
                          style={{
                            fontSize: 13.5,
                            fontWeight: '700',
                            color: colors.text,
                            marginTop: 4
                          }}
                        >
                          Direct phone call to Priya (Seattle, +1-206) & Rohan (London)
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                          Trigger time: Instant (&lt; 15 seconds)
                        </Text>
                      </View>

                      <View
                        style={{
                          flex: 1,
                          minWidth: 240,
                          padding: 14,
                          borderRadius: 12,
                          backgroundColor: colors.cardSecondary,
                          borderWidth: 1,
                          borderColor: colors.borderSubtle
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '800',
                            color: '#007aff',
                            textTransform: 'uppercase'
                          }}
                        >
                          Tier 2: Local India Emergency Contact
                        </Text>
                        <Text
                          style={{
                            fontSize: 13.5,
                            fontWeight: '700',
                            color: colors.text,
                            marginTop: 4
                          }}
                        >
                          Suresh K. (Brother in Chennai, 5 km away)
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                          Simultaneous SMS & automated call
                        </Text>
                      </View>

                      <View
                        style={{
                          flex: 1,
                          minWidth: 240,
                          padding: 14,
                          borderRadius: 12,
                          backgroundColor: colors.cardSecondary,
                          borderWidth: 1,
                          borderColor: colors.borderSubtle
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '800',
                            color: '#16a34a',
                            textTransform: 'uppercase'
                          }}
                        >
                          Tier 3: Ambulance Dispatch
                        </Text>
                        <Text
                          style={{
                            fontSize: 13.5,
                            fontWeight: '700',
                            color: colors.text,
                            marginTop: 4
                          }}
                        >
                          Apollo Hospitals Emergency (Greams Rd, 3.8 km)
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                          GPS dispatched directly to residence
                        </Text>
                      </View>
                    </View>
                  </View>
                )}

                {activeTab === 'doctor' && (
                  <View style={{ gap: 14 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 10
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <View
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 10,
                            backgroundColor: '#9333ea',
                            alignItems: 'center',
                            justifyContent: 'center'
                          }}
                        >
                          <FileText size={18} color="#ffffff" />
                        </View>
                        <View>
                          <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                            1-Click Clinical Doctor PDF Generator
                          </Text>
                          <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                            Formatted for Indian Cardiologists & Geriatricians (Max, Apollo, Fortis)
                          </Text>
                        </View>
                      </View>
                      <TouchableOpacity
                        onPress={openSampleSummaryPdf}
                        activeOpacity={0.8}
                        style={{
                          paddingHorizontal: 14,
                          paddingVertical: 6,
                          borderRadius: 8,
                          backgroundColor: '#007aff'
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '800', color: '#ffffff' }}>
                          Download Sample PDF
                        </Text>
                      </TouchableOpacity>
                    </View>

                    <View
                      style={{
                        padding: 16,
                        borderRadius: 14,
                        backgroundColor: colors.cardSecondary,
                        borderWidth: 1,
                        borderColor: colors.borderSubtle
                      }}
                    >
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>
                        Included in 30-Day Clinical Summary:
                      </Text>
                      <View
                        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 10 }}
                      >
                        <View
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 6,
                            backgroundColor: isDark ? '#1e293b' : '#ffffff',
                            borderWidth: 1,
                            borderColor: colors.border
                          }}
                        >
                          <Text style={{ fontSize: 11, color: colors.text }}>
                            ✓ 30-Day Mean Arterial Pressure (MAP)
                          </Text>
                        </View>
                        <View
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 6,
                            backgroundColor: isDark ? '#1e293b' : '#ffffff',
                            borderWidth: 1,
                            borderColor: colors.border
                          }}
                        >
                          <Text style={{ fontSize: 11, color: colors.text }}>
                            ✓ Nocturnal Blood Pressure Dips
                          </Text>
                        </View>
                        <View
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 6,
                            backgroundColor: isDark ? '#1e293b' : '#ffffff',
                            borderWidth: 1,
                            borderColor: colors.border
                          }}
                        >
                          <Text style={{ fontSize: 11, color: colors.text }}>
                            ✓ Resting Heart Rate Trend Curves
                          </Text>
                        </View>
                        <View
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 6,
                            backgroundColor: isDark ? '#1e293b' : '#ffffff',
                            borderWidth: 1,
                            borderColor: colors.border
                          }}
                        >
                          <Text style={{ fontSize: 11, color: colors.text }}>
                            ✓ 98.4% Medication Adherence Rate
                          </Text>
                        </View>
                      </View>
                    </View>
                  </View>
                )}
              </View>
            </View>
          </View>
        </View>

        {/* 4. Social Proof & Enterprise Tech Brand Strip */}
        <View
          style={{
            width: '100%',
            backgroundColor: isDark ? '#0b101d' : '#f8fafc',
            borderBottomWidth: 1,
            borderBottomColor: colors.borderSubtle,
            paddingVertical: isMobile ? 24 : 32,
            paddingHorizontal: isMobile ? 16 : isTablet ? 32 : 56
          }}
        >
          <View style={{ width: '100%', alignSelf: 'center', alignItems: 'center' }}>
            <Text
              style={{
                fontSize: 11,
                fontWeight: '800',
                color: colors.textMuted,
                textTransform: 'uppercase',
                letterSpacing: 1.5,
                marginBottom: 16,
                textAlign: 'center'
              }}
            >
              TRUSTED BY OVERSEAS INDIAN LEADERS & ENGINEERS AT
            </Text>
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'center',
                alignItems: 'center',
                gap: isMobile ? 10 : 14
              }}
            >
              {brandLogos.map((brand, bIdx) => (
                <View
                  key={bIdx}
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 7,
                    borderRadius: 999,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#ffffff',
                    borderWidth: 1,
                    borderColor: colors.borderSubtle
                  }}
                >
                  <Text
                    style={{
                      fontSize: isMobile ? 11.5 : 12.5,
                      fontWeight: '800',
                      color: isDark ? '#94a3b8' : '#475569',
                      letterSpacing: 1.2
                    }}
                  >
                    {brand}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* 5. Metrics Strip */}
        <View
          style={{
            width: '100%',
            backgroundColor: colors.background,
            borderBottomWidth: 1,
            borderBottomColor: colors.borderSubtle,
            paddingVertical: isMobile ? 28 : 36,
            paddingHorizontal: isMobile ? 16 : isTablet ? 32 : 56
          }}
        >
          <View style={{ width: '100%', alignSelf: 'center' }}>
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: isMobile ? 12 : 16
              }}
            >
              {stats.map((st, i) => {
                const Icon = st.icon;
                return (
                  <View
                    key={i}
                    style={{
                      flex: 1,
                      minWidth: isMobile ? '100%' : 240,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 16,
                      padding: isMobile ? 18 : 22,
                      borderRadius: 18,
                      backgroundColor: colors.card,
                      borderWidth: 1,
                      borderColor: colors.borderSubtle,
                      shadowColor: '#000',
                      shadowOpacity: isDark ? 0.25 : 0.04,
                      shadowRadius: 12
                    }}
                  >
                    <View
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 12,
                        backgroundColor: st.bg,
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                    >
                      <Icon size={24} color={st.accent} />
                    </View>
                    <View style={{ flex: 1, flexShrink: 1 }}>
                      <Text style={{ fontSize: 28, fontWeight: '900', color: colors.text }}>
                        {st.value}
                      </Text>
                      <Text
                        style={{
                          fontSize: 13.5,
                          fontWeight: '700',
                          color: colors.text,
                          marginTop: 1
                        }}
                      >
                        {st.label}
                      </Text>
                      <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 1 }}>
                        {st.sublabel}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        </View>

        {/* 6. Bento Grid Capabilities Section */}
        <View
          style={{
            width: '100%',
            backgroundColor: isDark ? '#080c14' : '#ffffff',
            paddingVertical: isMobile ? 48 : 72,
            paddingHorizontal: isMobile ? 16 : isTablet ? 32 : 56
          }}
        >
          <View style={{ width: '100%', alignSelf: 'center' }}>
            <View style={{ alignItems: 'center', marginBottom: isMobile ? 32 : 48 }}>
              <View
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 4,
                  borderRadius: 20,
                  backgroundColor: isDark ? 'rgba(0, 122, 255, 0.12)' : '#eff6ff',
                  borderWidth: 1,
                  borderColor: isDark ? 'rgba(0, 122, 255, 0.3)' : '#bfdbfe',
                  marginBottom: 10
                }}
              >
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: '800',
                    color: '#007aff',
                    textTransform: 'uppercase',
                    letterSpacing: 1.2
                  }}
                >
                  ENGINEERED FOR NRI FAMILIES
                </Text>
              </View>
              <Text
                style={{
                  fontSize: isMobile ? 28 : 36,
                  fontWeight: '900',
                  color: colors.text,
                  textAlign: 'center',
                  letterSpacing: -1
                }}
              >
                Everything you need to protect your parents.
              </Text>
              <Text
                style={{
                  fontSize: isMobile ? 15 : 16.5,
                  color: colors.textSecondary,
                  textAlign: 'center',
                  marginTop: 12,
                  maxWidth: 640
                }}
              >
                No bulky gadgets or app fatigue for parents. Real clinical metrics and immediate
                emergency action for you.
              </Text>
            </View>

            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: isMobile ? 16 : 20,
                justifyContent: 'space-between'
              }}
            >
              {bentoFeatures.map((feat, idx) => {
                const Icon = feat.icon;
                return (
                  <View
                    key={idx}
                    style={{
                      width: isMobile ? '100%' : '48.8%',
                      minWidth: isMobile ? '100%' : 320,
                      padding: isMobile ? 22 : 28,
                      borderRadius: 20,
                      backgroundColor: colors.card,
                      borderWidth: 1,
                      borderColor: colors.border,
                      shadowColor: '#000',
                      shadowOpacity: isDark ? 0.3 : 0.04,
                      shadowRadius: 14
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 16
                      }}
                    >
                      <View
                        style={{
                          width: 46,
                          height: 46,
                          borderRadius: 12,
                          backgroundColor: isDark ? `${feat.accent}20` : `${feat.accent}15`,
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                      >
                        <Icon size={24} color={feat.accent} />
                      </View>
                      <View
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 4,
                          borderRadius: 6,
                          backgroundColor: isDark ? `${feat.accent}20` : `${feat.accent}15`
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: feat.accent }}>
                          {feat.tag}
                        </Text>
                      </View>
                    </View>

                    <Text
                      style={{
                        fontSize: 21,
                        fontWeight: '900',
                        color: colors.text,
                        letterSpacing: -0.4
                      }}
                    >
                      {feat.title}
                    </Text>
                    <Text
                      style={{
                        fontSize: 14,
                        color: colors.textSecondary,
                        marginTop: 10,
                        lineHeight: 22
                      }}
                    >
                      {feat.desc}
                    </Text>

                    <View
                      style={{
                        marginTop: 18,
                        paddingTop: 12,
                        borderTopWidth: 1,
                        borderTopColor: colors.borderSubtle,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6
                      }}
                    >
                      <CheckCircle2 size={15} color={feat.accent} />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
                        {feat.highlight}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        </View>

        {/* 7. Effortless 3-Step Setup (Clean Modern Cards) */}
        <View
          style={{
            width: '100%',
            backgroundColor: isDark ? '#0b101d' : '#f8fafc',
            paddingVertical: isMobile ? 48 : 68,
            paddingHorizontal: isMobile ? 16 : isTablet ? 32 : 56,
            borderTopWidth: 1,
            borderBottomWidth: 1,
            borderColor: colors.borderSubtle
          }}
        >
          <View style={{ width: '100%', alignSelf: 'center' }}>
            <View style={{ alignItems: 'center', marginBottom: isMobile ? 32 : 48 }}>
              <View
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 5,
                  borderRadius: 20,
                  backgroundColor: isDark ? 'rgba(0, 122, 255, 0.12)' : '#eff6ff',
                  borderWidth: 1,
                  borderColor: isDark ? 'rgba(0, 122, 255, 0.3)' : '#bfdbfe',
                  marginBottom: 12
                }}
              >
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: '800',
                    color: '#007aff',
                    textTransform: 'uppercase',
                    letterSpacing: 1.2
                  }}
                >
                  ZERO FRICTION ONBOARDING
                </Text>
              </View>
              <Text
                style={{
                  fontSize: isMobile ? 28 : 36,
                  fontWeight: '900',
                  color: colors.text,
                  textAlign: 'center',
                  letterSpacing: -0.8
                }}
              >
                Up and running in 3 effortless steps.
              </Text>
              <Text
                style={{
                  fontSize: isMobile ? 15 : 17,
                  color: colors.textSecondary,
                  marginTop: 10,
                  textAlign: 'center',
                  maxWidth: 640
                }}
              >
                Designed specifically so your parents in India never have to install an app or
                remember passwords.
              </Text>
            </View>

            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: isMobile ? 16 : 24,
                justifyContent: 'space-between'
              }}
            >
              {steps.map((st, sIdx) => {
                const StepIcon = st.icon;
                return (
                  <View
                    key={sIdx}
                    style={{
                      flex: 1,
                      minWidth: isMobile ? '100%' : 300,
                      padding: isMobile ? 22 : 30,
                      borderRadius: 20,
                      backgroundColor: colors.card,
                      borderWidth: 1,
                      borderColor: colors.border,
                      shadowColor: '#000',
                      shadowOpacity: isDark ? 0.2 : 0.04,
                      shadowRadius: 12
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 18
                      }}
                    >
                      <View
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 14,
                          backgroundColor: isDark ? 'rgba(0, 122, 255, 0.15)' : '#eff6ff',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                      >
                        <StepIcon size={24} color="#007aff" />
                      </View>
                      <View
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 4,
                          borderRadius: 6,
                          backgroundColor: isDark ? 'rgba(0, 122, 255, 0.1)' : '#eff6ff'
                        }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#007aff' }}>
                          STEP {st.step}
                        </Text>
                      </View>
                    </View>

                    <Text
                      style={{
                        fontSize: 20,
                        fontWeight: '900',
                        color: colors.text,
                        letterSpacing: -0.3
                      }}
                    >
                      {st.title}
                    </Text>
                    <Text
                      style={{
                        fontSize: 14,
                        color: colors.textSecondary,
                        marginTop: 10,
                        lineHeight: 23
                      }}
                    >
                      {st.desc}
                    </Text>

                    <View
                      style={{
                        marginTop: 20,
                        paddingTop: 14,
                        borderTopWidth: 1,
                        borderTopColor: colors.borderSubtle,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6
                      }}
                    >
                      <CheckCircle2 size={15} color="#16a34a" />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
                        {st.badge}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        </View>

        {/* 8. Pricing Plans Section (Crucial for any high-converting marketing page) */}
        <View
          style={{
            width: '100%',
            backgroundColor: isDark ? '#080c14' : '#ffffff',
            paddingVertical: isMobile ? 48 : 76,
            paddingHorizontal: isMobile ? 16 : isTablet ? 32 : 56
          }}
        >
          <View style={{ width: '100%', alignSelf: 'center' }}>
            <View style={{ alignItems: 'center', marginBottom: isMobile ? 32 : 44 }}>
              <Text
                style={{
                  fontSize: 11.5,
                  fontWeight: '800',
                  color: '#007aff',
                  textTransform: 'uppercase',
                  letterSpacing: 1.2,
                  marginBottom: 8
                }}
              >
                TRANSPARENT PLANS
              </Text>
              <Text
                style={{
                  fontSize: isMobile ? 28 : 36,
                  fontWeight: '900',
                  color: colors.text,
                  textAlign: 'center',
                  letterSpacing: -0.8
                }}
              >
                Predictable protection for your parents.
              </Text>
              <Text
                style={{
                  fontSize: isMobile ? 15 : 16.5,
                  color: colors.textSecondary,
                  marginTop: 8,
                  textAlign: 'center'
                }}
              >
                Every plan includes a 14-day free trial. Cancel anytime with 1 click.
              </Text>

              {/* Billing Toggle (Monthly vs Annual) */}
              <View
                style={{
                  marginTop: 24,
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: colors.cardSecondary,
                  borderRadius: 10,
                  padding: 4,
                  borderWidth: 1,
                  borderColor: colors.border
                }}
              >
                <TouchableOpacity
                  onPress={() => setBillingCycle('monthly')}
                  activeOpacity={0.8}
                  style={{
                    paddingHorizontal: 16,
                    paddingVertical: 7,
                    borderRadius: 8,
                    backgroundColor: billingCycle === 'monthly' ? '#007aff' : 'transparent'
                  }}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '700',
                      color: billingCycle === 'monthly' ? '#ffffff' : colors.textSecondary
                    }}
                  >
                    Monthly Billing
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setBillingCycle('annual')}
                  activeOpacity={0.8}
                  style={{
                    paddingHorizontal: 16,
                    paddingVertical: 7,
                    borderRadius: 8,
                    backgroundColor: billingCycle === 'annual' ? '#007aff' : 'transparent',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6
                  }}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '700',
                      color: billingCycle === 'annual' ? '#ffffff' : colors.textSecondary
                    }}
                  >
                    Annual Billing
                  </Text>
                  <View
                    style={{
                      backgroundColor: billingCycle === 'annual' ? '#ffffff' : '#16a34a',
                      paddingHorizontal: 6,
                      paddingVertical: 2,
                      borderRadius: 4
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 10,
                        fontWeight: '800',
                        color: billingCycle === 'annual' ? '#007aff' : '#ffffff'
                      }}
                    >
                      SAVE 20%
                    </Text>
                  </View>
                </TouchableOpacity>
              </View>
            </View>

            {/* 3 Pricing Cards */}
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: isMobile ? 20 : 24,
                justifyContent: 'center',
                alignItems: 'stretch'
              }}
            >
              {pricingPlans.map((plan, pIdx) => {
                const price = billingCycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;
                return (
                  <View
                    key={pIdx}
                    style={{
                      flex: 1,
                      minWidth: isMobile ? '100%' : 320,
                      padding: isMobile ? 24 : 34,
                      borderRadius: 22,
                      backgroundColor: colors.card,
                      borderWidth: plan.popular ? 2 : 1,
                      borderColor: plan.popular ? '#007aff' : colors.border,
                      shadowColor: plan.popular ? '#007aff' : '#000',
                      shadowOpacity: plan.popular ? 0.25 : 0.05,
                      shadowRadius: plan.popular ? 20 : 10,
                      position: 'relative'
                    }}
                  >
                    {plan.popular && (
                      <View
                        style={{
                          position: 'absolute',
                          top: -12,
                          alignSelf: 'center',
                          backgroundColor: '#007aff',
                          paddingHorizontal: 14,
                          paddingVertical: 4,
                          borderRadius: 20
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#ffffff' }}>
                          MOST POPULAR FOR NRI FAMILIES
                        </Text>
                      </View>
                    )}

                    <Text style={{ fontSize: 22, fontWeight: '900', color: colors.text }}>
                      {plan.name}
                    </Text>
                    <Text
                      style={{
                        fontSize: 13,
                        color: colors.textSecondary,
                        marginTop: 6,
                        minHeight: 38
                      }}
                    >
                      {plan.tagline}
                    </Text>

                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'baseline',
                        marginTop: 18,
                        marginBottom: 20
                      }}
                    >
                      <Text style={{ fontSize: 44, fontWeight: '900', color: colors.text }}>
                        {price}
                      </Text>
                      <Text style={{ fontSize: 14, color: colors.textMuted, marginLeft: 4 }}>
                        / month {billingCycle === 'annual' ? '(billed yearly)' : ''}
                      </Text>
                    </View>

                    <TouchableOpacity
                      onPress={() => navigateToApp(router, '/(auth)/sign-up')}
                      activeOpacity={0.88}
                      style={{
                        paddingVertical: 13,
                        borderRadius: 10,
                        backgroundColor: plan.popular
                          ? '#007aff'
                          : isDark
                            ? colors.cardSecondary
                            : '#f1f5f9',
                        borderWidth: plan.popular ? 0 : 1,
                        borderColor: colors.border,
                        alignItems: 'center',
                        marginBottom: 24
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 14,
                          fontWeight: '800',
                          color: plan.popular ? '#ffffff' : colors.text
                        }}
                      >
                        Start 14-Day Free Trial
                      </Text>
                    </TouchableOpacity>

                    <View style={{ gap: 10 }}>
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '800',
                          color: colors.text,
                          textTransform: 'uppercase'
                        }}
                      >
                        WHAT'S INCLUDED:
                      </Text>
                      {plan.features.map((feat, fIdx) => (
                        <View
                          key={fIdx}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                        >
                          <Check size={16} color="#16a34a" />
                          <Text style={{ fontSize: 13, color: colors.textSecondary }}>{feat}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        </View>

        {/* 9. Reviews & Testimonials */}
        <View
          style={{
            width: '100%',
            backgroundColor: isDark ? '#0b101d' : '#f8fafc',
            paddingVertical: isMobile ? 48 : 68,
            paddingHorizontal: isMobile ? 16 : isTablet ? 32 : 56,
            borderTopWidth: 1,
            borderBottomWidth: 1,
            borderColor: colors.borderSubtle
          }}
        >
          <View style={{ width: '100%', alignSelf: 'center' }}>
            <View style={{ alignItems: 'center', marginBottom: isMobile ? 28 : 44 }}>
              <Text
                style={{
                  fontSize: 11.5,
                  fontWeight: '800',
                  color: '#007aff',
                  textTransform: 'uppercase',
                  letterSpacing: 1.2,
                  marginBottom: 8
                }}
              >
                REAL STORIES
              </Text>
              <Text
                style={{
                  fontSize: isMobile ? 26 : 34,
                  fontWeight: '900',
                  color: colors.text,
                  textAlign: 'center',
                  letterSpacing: -0.8
                }}
              >
                Trusted by NRI families and doctors worldwide.
              </Text>
            </View>

            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: isMobile ? 16 : 24,
                justifyContent: 'space-between'
              }}
            >
              {reviews.map((rev, rIdx) => (
                <View
                  key={rIdx}
                  style={{
                    flex: 1,
                    minWidth: isMobile ? '100%' : 300,
                    padding: isMobile ? 22 : 28,
                    borderRadius: 20,
                    backgroundColor: colors.card,
                    borderWidth: 1,
                    borderColor: colors.border
                  }}
                >
                  <View style={{ flexDirection: 'row', gap: 3, marginBottom: 14 }}>
                    {[...Array(rev.rating)].map((_, i) => (
                      <Star key={i} size={15} color="#f59e0b" fill="#f59e0b" />
                    ))}
                  </View>
                  <Text
                    style={{
                      fontSize: 14.5,
                      color: isDark ? '#cbd5e1' : '#334155',
                      lineHeight: 24,
                      fontStyle: 'italic'
                    }}
                  >
                    "{rev.quote}"
                  </Text>
                  <View
                    style={{
                      marginTop: 20,
                      paddingTop: 14,
                      borderTopWidth: 1,
                      borderTopColor: colors.borderSubtle,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between'
                    }}
                  >
                    <View>
                      <Text style={{ fontSize: 14.5, fontWeight: '800', color: colors.text }}>
                        {rev.author}
                      </Text>
                      <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 1 }}>
                        {rev.role}
                      </Text>
                    </View>
                    <View
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 6,
                        backgroundColor: isDark ? 'rgba(0, 122, 255, 0.1)' : '#eff6ff'
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#007aff' }}>
                        {rev.parent}
                      </Text>
                    </View>
                  </View>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* 10. FAQ Accordion */}
        <View
          style={{
            width: '100%',
            backgroundColor: isDark ? '#080c14' : '#ffffff',
            paddingVertical: isMobile ? 48 : 68,
            paddingHorizontal: isMobile ? 16 : isTablet ? 32 : 56
          }}
        >
          <View style={{ width: '100%', alignSelf: 'center' }}>
            <View style={{ alignItems: 'center', marginBottom: isMobile ? 28 : 40 }}>
              <Text
                style={{
                  fontSize: 11.5,
                  fontWeight: '800',
                  color: '#007aff',
                  textTransform: 'uppercase',
                  letterSpacing: 1.2,
                  marginBottom: 8
                }}
              >
                FREQUENTLY ASKED QUESTIONS
              </Text>
              <Text
                style={{
                  fontSize: isMobile ? 26 : 34,
                  fontWeight: '900',
                  color: colors.text,
                  textAlign: 'center',
                  letterSpacing: -0.8
                }}
              >
                Answers to common family questions.
              </Text>
            </View>

            <View style={{ gap: 14 }}>
              {faqs.map((faq, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <TouchableOpacity
                    key={idx}
                    onPress={() => setOpenFaq(isOpen ? null : idx)}
                    activeOpacity={0.85}
                    style={{
                      padding: 22,
                      borderRadius: 18,
                      backgroundColor: colors.card,
                      borderWidth: 1,
                      borderColor: isOpen ? '#007aff' : colors.border
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between'
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 15.5,
                          fontWeight: '800',
                          color: colors.text,
                          flex: 1,
                          paddingRight: 16
                        }}
                      >
                        {faq.q}
                      </Text>
                      {isOpen ? (
                        <ChevronUp size={20} color="#007aff" />
                      ) : (
                        <ChevronDown size={20} color={colors.textSecondary} />
                      )}
                    </View>
                    {isOpen && (
                      <Text
                        style={{
                          fontSize: 14.5,
                          color: colors.textSecondary,
                          marginTop: 14,
                          paddingTop: 14,
                          borderTopWidth: 1,
                          borderTopColor: colors.borderSubtle,
                          lineHeight: 24
                        }}
                      >
                        {faq.a}
                      </Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>

        {/* 10A. Wearable Devices Hardware Store */}
        <WearableStoreSection onViewAllPress={() => router.push('/(auth)/devices')} />

        {/* 10B. About Us & Meet the Founder */}
        <View
          style={{
            width: '100%',
            paddingVertical: isMobile ? 48 : 72,
            paddingHorizontal: isMobile ? 16 : isTablet ? 32 : 56,
            backgroundColor: colors.background
          }}
        >
          <View style={{ width: '100%', alignSelf: 'center', gap: 28 }}>
            <View style={{ alignItems: 'center' }}>
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '800',
                  color: '#007aff',
                  textTransform: 'uppercase',
                  letterSpacing: 1.4,
                  marginBottom: 8
                }}
              >
                About Us • Our Story
              </Text>
              <Text
                style={{
                  fontSize: isMobile ? 26 : 36,
                  fontWeight: '900',
                  color: colors.text,
                  textAlign: 'center',
                  letterSpacing: -0.6,
                  maxWidth: 820
                }}
              >
                Built by a Doctor, Pharmacist, and AI Engineer Who Lived the Distance
              </Text>
            </View>

            {/* Founder Card + Story */}
            <View
              style={{
                backgroundColor: colors.card,
                borderRadius: 24,
                padding: isMobile ? 20 : 34,
                borderWidth: 1,
                borderColor: colors.border,
                flexDirection: isMobile ? 'column' : 'row',
                alignItems: isMobile ? 'center' : 'flex-start',
                gap: 28
              }}
            >
              <View style={{ alignItems: 'center', gap: 10 }}>
                <Image
                  source={founderImage}
                  style={{
                    width: isMobile ? 150 : 190,
                    height: isMobile ? 150 : 190,
                    borderRadius: 24,
                    backgroundColor: '#e2e8f0'
                  }}
                  resizeMode="cover"
                />
                <View style={{ alignItems: 'center' }}>
                  <Text style={{ fontSize: 18, fontWeight: '900', color: colors.text }}>
                    Dr. Kalyan Kalwa
                  </Text>
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: '#007aff',
                      textAlign: 'center'
                    }}
                  >
                    Founder • Physician & Pharmacist
                  </Text>
                </View>
              </View>

              <View style={{ flex: 1, gap: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Stethoscope size={16} color="#007aff" />
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '800',
                      color: '#007aff',
                      textTransform: 'uppercase'
                    }}
                  >
                    The Phone Call Every Child Living Abroad Knows
                  </Text>
                </View>
                <Text style={{ fontSize: 14.5, color: colors.textSecondary, lineHeight: 23 }}>
                  For many years in Boston, Dr. Kalyan Kalwa knew the quiet anxiety every child
                  living abroad carries: weekend calls home to India filled with warm small talk,
                  and sudden weekday calls that instantly triggered panic. Like most parents, they
                  rarely shared the full picture of their health, leaving him wishing for better
                  visibility from thousands of miles away.
                </Text>
                <Text style={{ fontSize: 14.5, color: colors.textSecondary, lineHeight: 23 }}>
                  Drawing on his background as a licensed physician, pharmacist, and AI programmer,
                  Dr. Kalwa created KinGuardian so Non-Resident Indians (NRIs) don't have to rely on
                  guesswork. By combining daily mood and wellness check-ins, medication tracking,
                  wearable health data, and AI-powered analysis, KinGuardian helps you "be there for
                  your parents, even when you're far away."
                </Text>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 6 }}>
                  <TouchableOpacity
                    onPress={() => router.push('/(auth)/about')}
                    style={{
                      backgroundColor: isDark ? 'rgba(0,122,255,0.16)' : '#eff6ff',
                      paddingHorizontal: 18,
                      paddingVertical: 11,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: isDark ? 'rgba(0,122,255,0.35)' : '#bfdbfe',
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6
                    }}
                  >
                    <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#007aff' }}>
                      Read Full Founder Story & Mission
                    </Text>
                    <ArrowRight size={15} color="#007aff" />
                  </TouchableOpacity>
                </View>
              </View>
            </View>

            {/* Our Story + Engineering Leadership */}
            <View
              style={{
                backgroundColor: colors.card,
                borderRadius: 24,
                padding: isMobile ? 20 : 34,
                borderWidth: 1,
                borderColor: colors.border,
                flexDirection: isMobile ? 'column' : 'row',
                alignItems: isMobile ? 'center' : 'flex-start',
                gap: 28
              }}
            >
              {/* Photo + name block (matches Dr. Kalyan layout) */}
              <View style={{ alignItems: 'center', gap: 10 }}>
                <Image
                  source={teamPranjalImage}
                  style={{
                    width: isMobile ? 150 : 190,
                    height: isMobile ? 150 : 190,
                    borderRadius: 24,
                    backgroundColor: '#e2e8f0'
                  }}
                  resizeMode="cover"
                />
                <View style={{ alignItems: 'center' }}>
                  <Text style={{ fontSize: 18, fontWeight: '900', color: colors.text }}>
                    Pranjal Chirmade
                  </Text>
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: '#007aff',
                      textAlign: 'center'
                    }}
                  >
                    AI Software Engineer
                  </Text>
                  <Text
                    style={{
                      fontSize: 11.5,
                      fontWeight: '600',
                      color: '#16a34a',
                      textAlign: 'center'
                    }}
                  >
                    Full-Stack Developer
                  </Text>
                </View>
              </View>

              {/* Story + CTA */}
              <View style={{ flex: 1, gap: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Sparkles size={16} color="#007aff" />
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: '800',
                      color: '#007aff',
                      textTransform: 'uppercase'
                    }}
                  >
                    Engineering KinGuardian From the Ground Up
                  </Text>
                </View>
                <Text style={{ fontSize: 14.5, color: colors.textSecondary, lineHeight: 23 }}>
                  Pranjal Chirmade architected KinGuardian's entire cross-border mobile and web
                  platform — from real-time Google Health Connect wearable telemetry sync and
                  automated WhatsApp family care loops to the Gemini AI clinical assistant that
                  answers complex health questions in plain English, any time of day.
                </Text>
                <Text style={{ fontSize: 14.5, color: colors.textSecondary, lineHeight: 23 }}>
                  Building on a passion for AI and human-centered design, Pranjal ensures that every
                  NRI family gets a calm, reliable window into their parents' daily well-being — so
                  conversations go back to being about connection, not worry.
                </Text>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 6 }}>
                  <TouchableOpacity
                    onPress={() => router.push('/(auth)/about')}
                    style={{
                      backgroundColor: isDark ? 'rgba(0,122,255,0.16)' : '#eff6ff',
                      paddingHorizontal: 18,
                      paddingVertical: 11,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: isDark ? 'rgba(0,122,255,0.35)' : '#bfdbfe',
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6
                    }}
                  >
                    <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#007aff' }}>
                      Read Our Full Story
                    </Text>
                    <ArrowRight size={15} color="#007aff" />
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* 11. Final High-Conversion Banner */}
        <View
          style={{
            width: '100%',
            paddingHorizontal: isMobile ? 16 : isTablet ? 32 : 56,
            paddingVertical: isMobile ? 36 : 56,
            backgroundColor: colors.background
          }}
        >
          <View
            style={{
              width: '100%',
              alignSelf: 'center',
              borderRadius: isMobile ? 20 : 28,
              backgroundColor: '#091326',
              borderWidth: 1,
              borderColor: 'rgba(0, 122, 255, 0.45)',
              paddingVertical: isMobile ? 40 : 68,
              paddingHorizontal: isMobile ? 20 : 48,
              alignItems: 'center',
              shadowColor: '#007aff',
              shadowOpacity: 0.35,
              shadowRadius: 28
            }}
          >
            <KinGuardianLogo size={52} borderRadius={14} style={{ marginBottom: 18 }} />
            <Text
              style={{
                fontSize: isMobile ? 28 : 40,
                fontWeight: '900',
                color: '#ffffff',
                textAlign: 'center',
                letterSpacing: -1
              }}
            >
              Give your parents the proactive care they deserve.
            </Text>
            <Text
              style={{
                fontSize: isMobile ? 15 : 17,
                color: '#cbd5e1',
                marginTop: 14,
                textAlign: 'center',
                maxWidth: 680,
                lineHeight: 26
              }}
            >
              Set up in 5 minutes with zero hardware lock-in. 100% WhatsApp-ready for your family in
              India.
            </Text>
            <View
              style={{
                marginTop: 30,
                flexDirection: isMobile ? 'column' : 'row',
                alignItems: 'center',
                gap: 14
              }}
            >
              <TouchableOpacity
                onPress={() => navigateToApp(router, '/(auth)/sign-up')}
                activeOpacity={0.9}
                style={{
                  backgroundColor: '#007aff',
                  paddingVertical: 16,
                  paddingHorizontal: isMobile ? 24 : 38,
                  borderRadius: 12,
                  shadowColor: '#007aff',
                  shadowOpacity: 0.4,
                  shadowRadius: 14,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8
                }}
              >
                <Text style={{ fontSize: 16, fontWeight: '800', color: '#ffffff' }}>
                  Start 14-Day Free Trial
                </Text>
                <ArrowRight size={18} color="#ffffff" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => router.push('/(auth)/pricing')}
                activeOpacity={0.85}
                style={{
                  backgroundColor: 'rgba(255,255,255,0.08)',
                  borderWidth: 1,
                  borderColor: 'rgba(255,255,255,0.2)',
                  paddingVertical: 16,
                  paddingHorizontal: 28,
                  borderRadius: 12
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: '700', color: '#ffffff' }}>
                  Compare Family Plans
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* 12. Modern Minimal Footer (Theme-adaptive & Crystal High Contrast) */}
        <View
          style={{
            width: '100%',
            backgroundColor: isDark ? '#050811' : '#f8fafc',
            paddingTop: isMobile ? 40 : 56,
            paddingBottom: 36,
            paddingHorizontal: isMobile ? 16 : isTablet ? 32 : 56,
            borderTopWidth: 1,
            borderTopColor: colors.border
          }}
        >
          <View style={{ width: '100%', alignSelf: 'center' }}>
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                gap: isMobile ? 28 : 32,
                paddingBottom: 36,
                borderBottomWidth: 1,
                borderBottomColor: colors.borderSubtle
              }}
            >
              <View style={{ width: isMobile ? '100%' : '32%', minWidth: isMobile ? '100%' : 260 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <KinGuardianLogo size={36} borderRadius={10} />
                  <Text
                    style={{
                      fontSize: 20,
                      fontWeight: '900',
                      color: colors.text,
                      letterSpacing: -0.5
                    }}
                  >
                    KinGuardian
                  </Text>
                </View>
                <Text
                  style={{
                    fontSize: 13.5,
                    color: colors.textSecondary,
                    marginTop: 14,
                    lineHeight: 22,
                    maxWidth: 340
                  }}
                >
                  Passive biometric telemetry and emergency care coordination for global Indian
                  families. Keeping parents safe without changing their daily routines.
                </Text>
              </View>

              <View style={{ gap: 10 }}>
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: '800',
                    color: colors.text,
                    textTransform: 'uppercase',
                    letterSpacing: 1
                  }}
                >
                  Clinical Platform
                </Text>
                <TouchableOpacity onPress={() => router.push('/(auth)/features')}>
                  <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>
                    Telemetry Features
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => router.push('/(auth)/devices')}>
                  <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>
                    Wearable Devices Store
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => router.push('/(auth)/pricing')}>
                  <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>
                    Subscription Plans
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => router.push('/(auth)/security')}>
                  <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>
                    Security & Privacy
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => router.push('/(auth)/welcome')}>
                  <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>
                    Interactive Setup Tour
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={{ gap: 10 }}>
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: '800',
                    color: colors.text,
                    textTransform: 'uppercase',
                    letterSpacing: 1
                  }}
                >
                  Company & Care
                </Text>
                <TouchableOpacity onPress={() => router.push('/(auth)/about')}>
                  <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>
                    About Our Mission
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => navigateToApp(router, '/(auth)/sign-up')}>
                  <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>
                    Start 14-Day Free Trial
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => navigateToApp(router, '/(auth)/sign-in')}>
                  <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>
                    Overseas Family Portal
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={{ gap: 10 }}>
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: '800',
                    color: colors.text,
                    textTransform: 'uppercase',
                    letterSpacing: 1
                  }}
                >
                  Compliance & Legal
                </Text>
                <TouchableOpacity onPress={() => router.push('/(auth)/privacy')}>
                  <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>
                    Privacy Policy
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => router.push('/(auth)/terms')}>
                  <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>
                    Terms of Service
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            <View
              style={{
                paddingTop: 24,
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 12
              }}
            >
              <Text style={{ fontSize: 12, color: colors.textMuted }}>
                © {new Date().getFullYear()} KinGuardian Technologies Inc. All rights reserved.
              </Text>
              <Text style={{ fontSize: 12, color: colors.textMuted }}>
                Engineered for NRI Families in 🇺🇸 USA • 🇬🇧 UK • 🇨🇦 Canada • 🇦🇺 Australia • 🇸🇬
                Singapore • 🇦🇪 UAE • 🇮🇳 India
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
