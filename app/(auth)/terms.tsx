import { View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { KinGuardianLogo } from '../../src/components/KinGuardianLogo';

export default function TermsScreen() {
  const router = useRouter();

  const sections = [
    {
      title: '1. Medical & Non-Diagnostic Disclaimer',
      body: 'KinGuardian is an informational family care coordination and remote wellness monitoring platform. It is NOT a medical device, does not establish a doctor-patient relationship, and does not provide medical diagnoses, prescriptions, or clinical treatment. AI-generated explanations and trend summaries are for informational support only and must never replace consultation with a licensed physician.'
    },
    {
      title: '2. Emergency Services (108 / Local EMS)',
      body: 'In any life-threatening emergency (such as chest pain, severe shortness of breath, stroke symptoms, or unresponsiveness), immediately call India’s national emergency number (108 / 112) or your local emergency services. KinGuardian’s SOS escalation tools assist with family notifications and preparedness but cannot guarantee ambulance arrival times.'
    },
    {
      title: '3. Parent Consent & Authorized Family Access',
      body: 'Care coordinators enrolling an aging parent confirm that they have obtained the parent’s informed consent to receive health check-ins, wearable telemetry, and medication logs. Parents maintain independent control over their privacy settings and may opt out of sharing at any time.'
    },
    {
      title: '4. Subscriptions, 14-Day Free Trial & Cancellation',
      body: 'Paid plans include a 14-day free trial. You may cancel your subscription at any time prior to the renewal date with no cancellation fees. Hardware devices purchased through the Wearable Devices Store are subject to manufacturer warranty and regional shipping terms in India.'
    },
    {
      title: '5. Service Availability & Wearable Sync Limitations',
      body: 'Real-time health synchronization depends on parent device battery, Bluetooth pairing, Google Health Connect / Apple Health permissions, and mobile network connectivity in India. KinGuardian provides best-effort delivery and offline queueing where supported.'
    },
    {
      title: '6. Acceptable Use & Limitation of Liability',
      body: 'You agree to provide accurate emergency contact details, keep account credentials confidential, and refrain from uploading unlawful or falsified medical records. To the maximum extent permitted by applicable law, KinGuardian is not liable for indirect or consequential damages arising from network outages, third-party wearable inaccuracies, or delayed clinical care.'
    }
  ];

  return (
    <View style={{ flex: 1, backgroundColor: '#ffffff', width: '100%' }}>
      <View
        style={{
          width: '100%',
          backgroundColor: '#ffffff',
          borderBottomWidth: 1,
          borderBottomColor: '#f1f5f9',
          paddingHorizontal: 24,
          paddingVertical: 16,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}
      >
        <TouchableOpacity
          onPress={() => router.replace('/(auth)/landing')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
        >
          <ChevronLeft size={20} color="#007aff" />
          <KinGuardianLogo size={34} borderRadius={10} />
          <Text style={{ fontSize: 18, fontWeight: '900', color: '#0f172a' }}>KinGuardian</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={{ flex: 1, width: '100%' }} contentContainerStyle={{ paddingBottom: 80 }}>
        <View
          style={{
            width: '100%',
            maxWidth: 860,
            alignSelf: 'center',
            paddingHorizontal: 24,
            paddingVertical: 48
          }}
        >
          <Text style={{ fontSize: 32, fontWeight: '900', color: '#0f172a', marginBottom: 8 }}>
            Terms of Service
          </Text>
          <Text style={{ fontSize: 13, color: '#94a3b8', marginBottom: 28 }}>
            Last updated: December 2026
          </Text>

          <View style={{ gap: 24 }}>
            {sections.map((sec, idx) => (
              <View key={idx}>
                <Text style={{ fontSize: 18, fontWeight: '800', color: '#0f172a', marginBottom: 8 }}>
                  {sec.title}
                </Text>
                <Text style={{ fontSize: 14.5, color: '#475569', lineHeight: 24 }}>
                  {sec.body}
                </Text>
              </View>
            ))}

            <View
              style={{
                marginTop: 12,
                padding: 18,
                backgroundColor: '#f8fafc',
                borderRadius: 14,
                borderWidth: 1,
                borderColor: '#e2e8f0'
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: '800', color: '#0f172a', marginBottom: 4 }}>
                Questions About These Terms?
              </Text>
              <Text style={{ fontSize: 13, color: '#64748b', lineHeight: 20 }}>
                Contact: support@kinguardian.com
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
