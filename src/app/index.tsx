import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
  Platform,
  Animated,
  Easing,
  SafeAreaView,
  Dimensions,
  ActivityIndicator,
  StatusBar,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { readAsStringAsync, EncodingType } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as LocalAuthentication from 'expo-local-authentication';
import * as DocumentPicker from 'expo-document-picker';

// Import our offline wordlists and crypto tools
import { EFF_LARGE_WORDLIST, EFF_SHORT_WORDLIST } from '@/constants/wordlists';
import { MaxContentWidth } from '@/constants/theme';
import { encryptPayload, decryptPayload } from '@/utils/crypto';

// Types
interface SavedPassphrase {
  id: string;
  label: string;
  passphrase: string;
  wordCount: number;
  wordlist: 'large' | 'short';
  entropy: number;
  timestamp: number;
  username?: string; // Optional username field
}

const STORAGE_KEY = '@cryptoshield_diceware_passphrases';
const SCREEN_WIDTH = Dimensions.get('window').width;

// CSS Color Palette
const COLORS = {
  bg: '#0A0C10',
  card: '#151922',
  border: '#232B38',
  text: '#FFFFFF',
  textSecondary: '#8B949E',
  cyan: '#66FCF1',
  blue: '#4FACFE',
  blueGlow: '#00F2FE',
  green: '#2ECC71',
  yellow: '#F39C12',
  red: '#E74C3C',
  shadowColor: 'rgba(102, 252, 241, 0.2)',
};

// Cryptographically secure random helper (works on web and native)
const getSecureRandomNumber = (): number => {
  if (typeof window !== 'undefined' && window.crypto) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return arr[0] / (0xffffffff + 1);
  }
  // Fallback to random if crypto is not supported (standard for react-native-web fallbacks)
  return Math.random();
};

const getSecureDieRoll = (): number => {
  return Math.floor(getSecureRandomNumber() * 6) + 1;
};

// Calculate entropy in bits
const calculateEntropy = (wordCount: number, listType: 'large' | 'short'): number => {
  const bitsPerWord = listType === 'large' ? 12.9248 : 10.3398; // log2(7776) vs log2(1296)
  return parseFloat((wordCount * bitsPerWord).toFixed(1));
};

// Get strength details
const getStrengthInfo = (entropy: number) => {
  if (entropy < 50) {
    return { label: 'Weak', color: COLORS.red, desc: 'Brute-forceable' };
  } else if (entropy < 65) {
    return { label: 'Fair', color: COLORS.yellow, desc: 'Decent protection' };
  } else if (entropy < 80) {
    return { label: 'Strong', color: COLORS.blue, desc: 'Very secure' };
  } else {
    return { label: 'Ultra Secure', color: COLORS.green, desc: 'Impossible to crack' };
  }
};

// Calculate crack time estimate (assuming 1 trillion guesses per second)
const getCrackTime = (entropy: number): string => {
  const guessesPerSecond = 1e12; // 1 Trillion guesses/sec
  const totalGuesses = Math.pow(2, entropy);
  const seconds = totalGuesses / guessesPerSecond;

  if (seconds < 1) return 'Instantly';
  if (seconds < 60) return `${Math.round(seconds)} seconds`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} minutes`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} hours`;
  if (seconds < 31536000) return `${Math.round(seconds / 86400)} days`;
  
  const years = seconds / 31536000;
  if (years < 1000) return `${Math.round(years)} years`;
  if (years < 1e6) return `${Math.round(years / 1000)}k years`;
  if (years < 1e9) return `${Math.round(years / 1e6)} million years`;
  if (years < 1e12) return `${Math.round(years / 1e9)} billion years`;
  return 'Over a trillion years';
};

// Custom Vector Die dot positions (percentages)
const getDotPositions = (value: number) => {
  switch (value) {
    case 1:
      return [{ top: '50%', left: '50%' }];
    case 2:
      return [
        { top: '25%', left: '25%' },
        { top: '75%', left: '75%' },
      ];
    case 3:
      return [
        { top: '25%', left: '25%' },
        { top: '50%', left: '50%' },
        { top: '75%', left: '75%' },
      ];
    case 4:
      return [
        { top: '25%', left: '25%' },
        { top: '25%', left: '75%' },
        { top: '75%', left: '25%' },
        { top: '75%', left: '75%' },
      ];
    case 5:
      return [
        { top: '25%', left: '25%' },
        { top: '25%', left: '75%' },
        { top: '50%', left: '50%' },
        { top: '75%', left: '25%' },
        { top: '75%', left: '75%' },
      ];
    case 6:
      return [
        { top: '25%', left: '25%' },
        { top: '25%', left: '75%' },
        { top: '50%', left: '25%' },
        { top: '50%', left: '75%' },
        { top: '75%', left: '25%' },
        { top: '75%', left: '75%' },
      ];
    default:
      return [];
  }
};

// Dynamic styled interactive Die
const DynamicDie = ({ value, isRolling }: { value: number; isRolling: boolean }) => {
  const dots = getDotPositions(value);
  const spinValue = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (isRolling) {
      spinValue.setValue(0);
      Animated.timing(spinValue, {
        toValue: 1,
        duration: 500,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
      }).start();
    }
  }, [isRolling, value, spinValue]);

  const rotate = spinValue.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const scale = spinValue.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [1, 1.2, 1],
  });

  return (
    <Animated.View
      style={[
        styles.die,
        {
          transform: [
            { rotate: rotate },
            { scale: scale },
          ],
          borderColor: isRolling ? COLORS.blueGlow : COLORS.cyan,
        },
      ]}>
      {dots.map((pos, idx) => (
        <View
          key={idx}
          style={[
            styles.dieDot,
            {
              top: pos.top as any,
              left: pos.left as any,
              transform: [{ translateX: -4 }, { translateY: -4 }],
              backgroundColor: isRolling ? COLORS.blueGlow : COLORS.cyan,
            },
          ]}
        />
      ))}
    </Animated.View>
  );
};

export default function DicewareDashboard() {
  // Navigation State
  const [activeTab, setActiveTab] = useState<'generator' | 'manual' | 'vault'>('generator');

  // Generator Config State
  const [wordCount, setWordCount] = useState<number>(6);
  const [separator, setSeparator] = useState<string>('-');
  const [capitalize, setCapitalize] = useState<'title' | 'lower' | 'upper'>('title');
  const [includeNumber, setIncludeNumber] = useState<boolean>(false);
  const [includeSymbol, setIncludeSymbol] = useState<boolean>(false);
  const [selectedWordlist, setSelectedWordlist] = useState<'large' | 'short'>('large');

  // Generated State
  const [currentWords, setCurrentWords] = useState<string[]>([]);
  const [currentDiceRolls, setCurrentDiceRolls] = useState<string[]>([]);
  const [stableRandomNumber, setStableRandomNumber] = useState<string>('84');
  const [stableRandomSymbol, setStableRandomSymbol] = useState<string>('!');
  const [customAppend, setCustomAppend] = useState<string>('');
  const [isRolling, setIsRolling] = useState<boolean>(false);
  const [copyFeedback, setCopyFeedback] = useState<boolean>(false);
  
  // Save Modal States
  const [saveLabelPrompt, setSaveLabelPrompt] = useState<boolean>(false);
  const [customLabel, setCustomLabel] = useState<string>('');
  const [customUsername, setCustomUsername] = useState<string>('');

  // Physical Dice State
  const [manualList, setManualList] = useState<{ roll: string; word: string }[]>([]);
  const [manualInput, setManualInput] = useState<string>(''); // string of digits, e.g. "125"

  // Vault State
  const [vault, setVault] = useState<SavedPassphrase[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());

  // Biometrics and Lock States
  const [isVaultLocked, setIsVaultLocked] = useState<boolean>(true);

  // Manual Add Modal States
  const [isManualAddOpen, setIsManualAddOpen] = useState<boolean>(false);
  const [manualAddLabel, setManualAddLabel] = useState<string>('');
  const [manualAddUsername, setManualAddUsername] = useState<string>('');
  const [manualAddPassword, setManualAddPassword] = useState<string>('');

  // Editing Modal States (Fully replaces simple inline renaming)
  const [editingEntry, setEditingEntry] = useState<SavedPassphrase | null>(null);
  const [editLabel, setEditLabel] = useState<string>('');
  const [editUsername, setEditUsername] = useState<string>('');
  const [editPassword, setEditPassword] = useState<string>('');

  // Export Modal States
  const [isExportModalOpen, setIsExportModalOpen] = useState<boolean>(false);
  const [exportMethod, setExportMethod] = useState<'encrypted' | 'plaintext' | null>(null);
  const [exportPassphrase, setExportPassphrase] = useState<string>('');

  // Import Modal States
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [importMethod, setImportMethod] = useState<'file' | 'paste' | null>(null);
  const [importPayload, setImportPayload] = useState<string>('');
  const [importPassphrase, setImportPassphrase] = useState<string>('');
  const [isImportPassphraseRequired, setIsImportPassphraseRequired] = useState<boolean>(false);
  const [importedDataTemp, setImportedDataTemp] = useState<string>('');

  // On startup: load vault then prompt biometrics once for the session
  useEffect(() => {
    const initApp = async () => {
      // 1. Load persisted vault data
      try {
        const stored = await AsyncStorage.getItem(STORAGE_KEY);
        if (stored) {
          setVault(JSON.parse(stored));
        }
      } catch (e) {
        console.error('Error loading vault', e);
      }

      // 2. Prompt biometrics once — vault stays unlocked for the entire session
      try {
        const hasHardware = await LocalAuthentication.hasHardwareAsync();
        const isEnrolled = await LocalAuthentication.isEnrolledAsync();
        if (hasHardware && isEnrolled) {
          const result = await LocalAuthentication.authenticateAsync({
            promptMessage: 'Unlock DGV Vault',
            fallbackLabel: 'Use Device Passcode',
            disableDeviceFallback: false,
          });
          if (result.success) {
            setIsVaultLocked(false);
          }
          // If auth is dismissed/failed, vault stays locked — user can retry via the lock screen
        } else {
          // No biometrics enrolled: auto-unlock (web / simulators / unenrolled devices)
          setIsVaultLocked(false);
        }
      } catch (e) {
        console.error('Error during startup biometric check', e);
        setIsVaultLocked(false); // fail-open so the app is never permanently locked
      }
    };

    initApp();
  }, []);

  // Tab switcher — no longer re-locks; vault stays unlocked for the session
  const handleTabChange = (tab: 'generator' | 'manual' | 'vault') => {
    setActiveTab(tab);
    // If vault is still locked (e.g. user dismissed the startup prompt), offer to retry
    if (tab === 'vault' && isVaultLocked) {
      setTimeout(() => handleUnlockVault(), 150);
    }
  };

  // Manual unlock — used by the lock screen retry button and tab-change fallback
  const handleUnlockVault = async () => {
    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      if (hasHardware && isEnrolled) {
        const result = await LocalAuthentication.authenticateAsync({
          promptMessage: 'Unlock DGV Vault',
          fallbackLabel: 'Use Device Passcode',
          disableDeviceFallback: false,
        });
        if (result.success) setIsVaultLocked(false);
      } else {
        setIsVaultLocked(false);
      }
    } catch (e) {
      console.error('Error during manual biometric unlock', e);
      setIsVaultLocked(false);
    }
  };

  // Sync Vault to Storage
  const syncVault = async (updatedVault: SavedPassphrase[]) => {
    setVault(updatedVault);
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updatedVault));
    } catch (e) {
      console.error('Error syncing vault', e);
    }
  };

  // Generate a passphrase automatically
  const handleAutoGenerate = () => {
    setIsRolling(true);
    
    // Simulate dice rolling animation
    setTimeout(() => {
      const rolls: string[] = [];
      const words: string[] = [];
      const digitsPerWord = selectedWordlist === 'large' ? 5 : 4;
      const currentList = selectedWordlist === 'large' ? EFF_LARGE_WORDLIST : EFF_SHORT_WORDLIST;

      for (let w = 0; w < wordCount; w++) {
        let roll = '';
        for (let d = 0; d < digitsPerWord; d++) {
          roll += getSecureDieRoll().toString();
        }
        rolls.push(roll);
        
        // Find matching word (store raw lowercase word)
        let word = currentList[roll] || 'error';
        words.push(word.toLowerCase());
      }

      // Generate stable number/symbol for this session
      const randNum = Math.floor(getSecureRandomNumber() * 90) + 10; // 10-99
      const symbols = '!@#$%^&*?';
      const randSym = symbols[Math.floor(getSecureRandomNumber() * symbols.length)];

      setCurrentWords(words);
      setCurrentDiceRolls(rolls);
      setStableRandomNumber(randNum.toString());
      setStableRandomSymbol(randSym);
      setIsRolling(false);
    }, 500);
  };

  // Adjust word count dynamically, preserving rolled words when possible
  const handleWordCountChange = (newCount: number) => {
    if (newCount < 4 || newCount > 12) return;
    setWordCount(newCount);

    if (currentWords.length === 0) return;

    if (newCount < currentWords.length) {
      setCurrentWords(currentWords.slice(0, newCount));
      setCurrentDiceRolls(currentDiceRolls.slice(0, newCount));
    } else if (newCount > currentWords.length) {
      const wordsToAdd = newCount - currentWords.length;
      const newRolls = [...currentDiceRolls];
      const newWords = [...currentWords];
      const digitsPerWord = selectedWordlist === 'large' ? 5 : 4;
      const currentList = selectedWordlist === 'large' ? EFF_LARGE_WORDLIST : EFF_SHORT_WORDLIST;

      for (let i = 0; i < wordsToAdd; i++) {
        let roll = '';
        for (let d = 0; d < digitsPerWord; d++) {
          roll += getSecureDieRoll().toString();
        }
        newRolls.push(roll);
        
        let word = currentList[roll] || 'error';
        newWords.push(word.toLowerCase());
      }

      setCurrentWords(newWords);
      setCurrentDiceRolls(newRolls);
    }
  };

  // Change wordlist dynamically and regenerate rolls
  const handleWordlistChange = (newList: 'large' | 'short') => {
    setSelectedWordlist(newList);
    
    const rolls: string[] = [];
    const words: string[] = [];
    const digitsPerWord = newList === 'large' ? 5 : 4;
    const currentList = newList === 'large' ? EFF_LARGE_WORDLIST : EFF_SHORT_WORDLIST;

    for (let w = 0; w < wordCount; w++) {
      let roll = '';
      for (let d = 0; d < digitsPerWord; d++) {
        roll += getSecureDieRoll().toString();
      }
      rolls.push(roll);
      
      let word = currentList[roll] || 'error';
      words.push(word.toLowerCase());
    }

    setCurrentWords(words);
    setCurrentDiceRolls(rolls);
  };

  // Format the passphrase dynamically in real-time
  const getFormattedPassphrase = () => {
    if (currentWords.length === 0) return '';
    
    let formattedWords = currentWords.map((word) => {
      if (capitalize === 'title') {
        return word.charAt(0).toUpperCase() + word.slice(1);
      } else if (capitalize === 'upper') {
        return word.toUpperCase();
      } else {
        return word.toLowerCase();
      }
    });

    let finalPass = formattedWords.join(separator);

    if (includeNumber) {
      finalPass += (separator || '') + stableRandomNumber;
    }

    if (includeSymbol) {
      finalPass += stableRandomSymbol;
    }

    if (customAppend) {
      finalPass += customAppend;
    }

    return finalPass;
  };

  const currentPassphrase = getFormattedPassphrase();

  // Auto generate on initial mount
  useEffect(() => {
    if (currentWords.length === 0) {
      handleAutoGenerate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Copy to clipboard helper
  const handleCopyToClipboard = async (text: string) => {
    await Clipboard.setStringAsync(text);
    setCopyFeedback(true);
    setTimeout(() => setCopyFeedback(false), 2000);
  };

  // Add to vault
  const handleSaveToVault = () => {
    if (!currentPassphrase) return;
    setCustomLabel('');
    setCustomUsername('');
    setSaveLabelPrompt(true);
  };

  const confirmSaveToVault = () => {
    const labelText = customLabel.trim() || `Passphrase ${vault.length + 1}`;
    const newEntry: SavedPassphrase = {
      id: Date.now().toString(),
      label: labelText,
      username: customUsername.trim() || undefined,
      passphrase: currentPassphrase,
      wordCount,
      wordlist: selectedWordlist,
      entropy: calculateEntropy(wordCount, selectedWordlist),
      timestamp: Date.now(),
    };

    const updated = [newEntry, ...vault];
    syncVault(updated);
    setSaveLabelPrompt(false);
    
    // Switch to vault tab to view saved password securely
    setTimeout(() => {
      handleTabChange('vault');
    }, 300);
  };

  // Manual Dice Input Keypad Click
  const handleKeypadPress = (num: number) => {
    const maxDigits = selectedWordlist === 'large' ? 5 : 4;
    if (manualInput.length < maxDigits) {
      const nextInput = manualInput + num.toString();
      setManualInput(nextInput);

      // If full roll achieved, resolve it to a word
      if (nextInput.length === maxDigits) {
        setTimeout(() => {
          const currentList = selectedWordlist === 'large' ? EFF_LARGE_WORDLIST : EFF_SHORT_WORDLIST;
          let word = currentList[nextInput];
          
          if (word) {
            if (capitalize === 'title') {
              word = word.charAt(0).toUpperCase() + word.slice(1);
            } else if (capitalize === 'upper') {
              word = word.toUpperCase();
            } else {
              word = word.toLowerCase();
            }

            setManualList([...manualList, { roll: nextInput, word }]);
          } else {
            alert(`Invalid roll: ${nextInput}. This shouldn't happen!`);
          }
          setManualInput('');
        }, 150);
      }
    }
  };

  // Delete rolled word in manual list
  const deleteManualWord = (index: number) => {
    const nextList = [...manualList];
    nextList.splice(index, 1);
    setManualList(nextList);
  };

  // Get current manual draft passphrase
  const getManualDraft = (): string => {
    if (manualList.length === 0) return '';
    
    let formattedWords = manualList.map((item) => {
      let word = item.word.toLowerCase();
      if (capitalize === 'title') {
        return word.charAt(0).toUpperCase() + word.slice(1);
      } else if (capitalize === 'upper') {
        return word.toUpperCase();
      } else {
        return word.toLowerCase();
      }
    });

    let base = formattedWords.join(separator);
    
    if (includeNumber) {
      base += (separator || '') + stableRandomNumber;
    }
    if (includeSymbol) {
      base += stableRandomSymbol;
    }
    if (customAppend) {
      base += customAppend;
    }
    return base;
  };

  const handleSaveManualDraft = () => {
    const draft = getManualDraft();
    if (!draft) return;
    
    const count = manualList.length;
    const newEntry: SavedPassphrase = {
      id: Date.now().toString(),
      label: `Manual Roll (${count} words)`,
      passphrase: draft,
      wordCount: count,
      wordlist: selectedWordlist,
      entropy: calculateEntropy(count, selectedWordlist),
      timestamp: Date.now(),
    };

    syncVault([newEntry, ...vault]);
    setManualList([]);
    handleTabChange('vault');
  };

  // Vault Visibility Toggles
  const toggleVisibility = (id: string) => {
    const next = new Set(revealedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setRevealedIds(next);
  };

  // Manual Add Credential Handler
  const handleSaveManualAdd = () => {
    if (!manualAddPassword.trim()) {
      alert('Please enter a password.');
      return;
    }

    const labelText = manualAddLabel.trim() || `Manual Entry ${vault.length + 1}`;
    
    // Estimate manual password entropy
    const len = manualAddPassword.length;
    let pool = 0;
    if (/[a-z]/.test(manualAddPassword)) pool += 26;
    if (/[A-Z]/.test(manualAddPassword)) pool += 26;
    if (/[0-9]/.test(manualAddPassword)) pool += 10;
    if (/[^a-zA-Z0-9]/.test(manualAddPassword)) pool += 32;
    if (pool === 0) pool = 10;
    const calculatedEntropy = parseFloat((len * Math.log2(pool)).toFixed(1));

    const newEntry: SavedPassphrase = {
      id: Date.now().toString(),
      label: labelText,
      username: manualAddUsername.trim() || undefined,
      passphrase: manualAddPassword.trim(),
      wordCount: 0, // 0 indicates manually added
      wordlist: 'large',
      entropy: calculatedEntropy,
      timestamp: Date.now(),
    };

    const updated = [newEntry, ...vault];
    syncVault(updated);
    setIsManualAddOpen(false);
    
    // Clear inputs
    setManualAddLabel('');
    setManualAddUsername('');
    setManualAddPassword('');
  };

  // Edit Credential Handlers (Replacing inline rename)
  const handleStartEdit = (entry: SavedPassphrase) => {
    setEditingEntry(entry);
    setEditLabel(entry.label);
    setEditUsername(entry.username || '');
    setEditPassword(entry.passphrase);
  };

  const handleSaveEdit = () => {
    if (!editingEntry) return;
    if (!editPassword.trim()) {
      alert('Password cannot be empty.');
      return;
    }

    const updated = vault.map((item) => {
      if (item.id === editingEntry.id) {
        let entropy = item.entropy;
        // Re-calculate entropy if the password was manually updated
        if (editPassword !== item.passphrase) {
          const len = editPassword.length;
          let pool = 0;
          if (/[a-z]/.test(editPassword)) pool += 26;
          if (/[A-Z]/.test(editPassword)) pool += 26;
          if (/[0-9]/.test(editPassword)) pool += 10;
          if (/[^a-zA-Z0-9]/.test(editPassword)) pool += 32;
          if (pool === 0) pool = 10;
          entropy = parseFloat((len * Math.log2(pool)).toFixed(1));
        }

        return {
          ...item,
          label: editLabel.trim() || item.label,
          username: editUsername.trim() || undefined,
          passphrase: editPassword.trim(),
          entropy,
        };
      }
      return item;
    });

    syncVault(updated);
    setEditingEntry(null);
  };

  // Delete Entry
  const handleDeleteVaultEntry = (id: string) => {
    const updated = vault.filter((item) => item.id !== id);
    syncVault(updated);
  };

  // Plaintext Export Execution (Unsafe)
  const handleExecutePlaintextExport = async () => {
    if (vault.length === 0) {
      alert('Your vault is empty!');
      return;
    }

    let fileContent = `==============================================\n`;
    fileContent += `             DGV VAULT TEXT EXPORT            \n`;
    fileContent += ` Exported: ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString()}\n`;
    fileContent += ` Total Credentials: ${vault.length}\n`;
    fileContent += `==============================================\n\n`;

    vault.forEach((item, index) => {
      const dateStr = new Date(item.timestamp).toLocaleString();
      const strength = getStrengthInfo(item.entropy);
      fileContent += `${index + 1}. [${item.label}]\n`;
      if (item.username) {
        fileContent += `   Username:   ${item.username}\n`;
      }
      fileContent += `   Password:   ${item.passphrase}\n`;
      fileContent += `   Entropy:    ${item.entropy} bits (${strength.label})\n`;
      fileContent += `   Type:       ${item.wordCount > 0 ? 'Diceware (' + item.wordCount + ' words)' : 'Manual Entry'}\n`;
      fileContent += `   Saved:      ${dateStr}\n`;
      fileContent += `----------------------------------------------\n\n`;
    });

    if (Platform.OS === 'web') {
      try {
        const element = document.createElement('a');
        const file = new Blob([fileContent], { type: 'text/plain;charset=utf-8' });
        element.href = URL.createObjectURL(file);
        element.download = `dgv_vault_export_${Date.now()}.txt`;
        document.body.appendChild(element);
        element.click();
        document.body.removeChild(element);
      } catch (e) {
        console.error('Web plaintext export failed', e);
        alert('Failed to export vault.');
      }
    } else {
      try {
        const filename = `${documentDirectory}dgv_vault_plaintext.txt`;
        await writeAsStringAsync(filename, fileContent, {
          encoding: EncodingType.UTF8,
        });

        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(filename, {
            mimeType: 'text/plain',
            dialogTitle: 'Export Plaintext Credentials (UNSAFE)',
            UTI: 'public.plain-text',
          });
        } else {
          alert('Sharing sheet is not available.');
        }
      } catch (e) {
        console.error('Mobile export failed', e);
        alert('Failed to generate export file.');
      }
    }
    setIsExportModalOpen(false);
    setExportMethod(null);
  };

  // Encrypted Backup Export Execution (.DGV)
  const handleExecuteEncryptedExport = async () => {
    if (!exportPassphrase.trim()) {
      alert('Please enter a Master Passphrase to secure your backup.');
      return;
    }

    try {
      const jsonString = JSON.stringify(vault);
      const encryptedData = encryptPayload(jsonString, exportPassphrase);

      if (Platform.OS === 'web') {
        const element = document.createElement('a');
        const file = new Blob([encryptedData], { type: 'text/plain;charset=utf-8' });
        element.href = URL.createObjectURL(file);
        element.download = `dgv_vault_backup_${Date.now()}.dgv`;
        document.body.appendChild(element);
        element.click();
        document.body.removeChild(element);
      } else {
        const filename = `${documentDirectory}dgv_vault_backup_${Date.now()}.dgv`;
        await writeAsStringAsync(filename, encryptedData, {
          encoding: EncodingType.UTF8,
        });

        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(filename, {
            mimeType: 'text/plain',
            dialogTitle: 'Export Encrypted Backup',
            UTI: 'public.plain-text',
          });
        } else {
          alert('Sharing sheet is not available.');
        }
      }

      setIsExportModalOpen(false);
      setExportPassphrase('');
      setExportMethod(null);
      alert('🔐 Encrypted backup file exported successfully!');
    } catch (e) {
      console.error('Encrypted export failed', e);
      alert('Failed to export encrypted backup.');
    }
  };

  // Core Import & Decryption Logic
  const handleProcessImportPayload = (rawPayload: string, passphraseToUse?: string) => {
    try {
      const cleaned = rawPayload.trim();
      const isEncrypted = cleaned.split(':').length === 3;

      if (isEncrypted) {
        if (!passphraseToUse) {
          // Need to ask for passphrase
          setImportedDataTemp(cleaned);
          setIsImportPassphraseRequired(true);
          return;
        }

        try {
          const decrypted = decryptPayload(cleaned, passphraseToUse || importPassphrase);
          const parsed = JSON.parse(decrypted);
          mergeImportedVault(parsed);
          
          // Reset import states
          setIsImportModalOpen(false);
          setIsImportPassphraseRequired(false);
          setImportPayload('');
          setImportPassphrase('');
          setImportedDataTemp('');
        } catch {
          alert('❌ Incorrect master passphrase. Decryption failed.');
        }
      } else {
        // Plaintext JSON parsing
        try {
          const parsed = JSON.parse(cleaned);
          mergeImportedVault(parsed);
          setIsImportModalOpen(false);
          setImportPayload('');
        } catch {
          alert('❌ Invalid file format. The backup is neither a valid DGV encrypted string nor a valid JSON string.');
        }
      }
    } catch (e) {
      console.error('Import processing failed', e);
      alert('Failed to import backup.');
    }
  };

  // Trigger file picker — web uses a hidden <input type="file">, native uses DocumentPicker
  const handleImportFile = async () => {
    if (Platform.OS === 'web') {
      // Web: create a temporary hidden file input
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.dgv,.json,.txt,*/*';
      input.style.display = 'none';
      document.body.appendChild(input);
      input.onchange = () => {
        const file = input.files && input.files[0];
        if (!file) {
          document.body.removeChild(input);
          return;
        }
        const reader = new FileReader();
        reader.onload = (e) => {
          const text = e.target?.result as string;
          document.body.removeChild(input);
          if (text) handleProcessImportPayload(text);
        };
        reader.onerror = () => {
          document.body.removeChild(input);
          alert('Failed to read file.');
        };
        reader.readAsText(file, 'utf-8');
      };
      input.click();
    } else {
      // Native: use expo-document-picker + expo-file-system
      try {
        const result = await DocumentPicker.getDocumentAsync({
          type: '*/*',
          copyToCacheDirectory: true,
        });
        if (!result.canceled && result.assets && result.assets.length > 0) {
          const fileUri = result.assets[0].uri;
          let fileContent: string | null = null;

          // Try expo-file-system first (works for file:// URIs)
          try {
            fileContent = await readAsStringAsync(fileUri, {
              encoding: EncodingType.UTF8,
            });
          } catch {
            // Fallback for content:// URIs (Android document providers)
            const response = await fetch(fileUri);
            fileContent = await response.text();
          }

          if (fileContent) handleProcessImportPayload(fileContent);
        }
      } catch (e) {
        console.error('Document picker error', e);
        alert('Failed to select file.');
      }
    }
  };

  // Helper to merge imported cards into active vault list
  const mergeImportedVault = (importedItems: any[]) => {
    if (!Array.isArray(importedItems)) {
      alert('Invalid backup structure. Expected list of passwords.');
      return;
    }

    const validItems: SavedPassphrase[] = [];
    for (const item of importedItems) {
      if (item && typeof item === 'object' && item.passphrase) {
        validItems.push({
          id: item.id || (Date.now() + Math.random()).toString(),
          label: item.label || 'Imported Password',
          username: item.username || undefined,
          passphrase: item.passphrase,
          wordCount: typeof item.wordCount === 'number' ? item.wordCount : 0,
          wordlist: item.wordlist || 'large',
          entropy: typeof item.entropy === 'number' ? item.entropy : 40,
          timestamp: typeof item.timestamp === 'number' ? item.timestamp : Date.now(),
        });
      }
    }

    if (validItems.length === 0) {
      alert('No valid credentials found in import payload.');
      return;
    }

    // Merge without overriding existing item IDs
    const existingIds = new Set(vault.map((v) => v.id));
    const mergedList = [...vault];

    let importedCount = 0;
    validItems.forEach((item) => {
      if (existingIds.has(item.id)) {
        item.id = (Date.now() + Math.random()).toString();
      }
      mergedList.unshift(item); // insert at the top of active vault
      importedCount++;
    });

    syncVault(mergedList);
    alert(`🎉 Successfully imported ${importedCount} credentials into your vault!`);
  };

  // Filter vault items by search query
  const filteredVault = vault.filter(
    (item) =>
      item.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.passphrase.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const currentEntropy = calculateEntropy(wordCount, selectedWordlist);
  const currentStrength = getStrengthInfo(currentEntropy);
  const currentCrackTime = getCrackTime(currentEntropy);

  return (
    <SafeAreaView style={styles.appContainer}>
      {/* Brand Header */}
      <View style={styles.header}>
        <View style={styles.logoRow}>
          <Text style={styles.logoIcon}>🛡️</Text>
          <Text style={styles.logoText}>DGV</Text>
          <View style={styles.glowingDot} />
        </View>
        <Text style={styles.headerSubtitle}>Diceware Generator & Vault</Text>
      </View>

      {/* Segmented Control Navigation */}
      <View style={styles.tabContainer}>
        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'generator' && styles.activeTabButton]}
          onPress={() => handleTabChange('generator')}>
          <Text style={[styles.tabButtonText, activeTab === 'generator' && styles.activeTabButtonText]}>
            🎲 Auto Roll
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'manual' && styles.activeTabButton]}
          onPress={() => handleTabChange('manual')}>
          <Text style={[styles.tabButtonText, activeTab === 'manual' && styles.activeTabButtonText]}>
            ✍️ Physical
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'vault' && styles.activeTabButton]}
          onPress={() => handleTabChange('vault')}>
          <Text style={[styles.tabButtonText, activeTab === 'vault' && styles.activeTabButtonText]}>
            🔒 Vault ({vault.length})
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* TAB 1: AUTO GENERATOR */}
        {activeTab === 'generator' && (
          <View style={styles.panel}>
            {/* LARGE GLOWING PASSPHRASE DISPLAY CARD */}
            <View style={styles.passphraseCard}>
              <Text style={styles.passphraseLabel}>GENERATED PASSPHRASE</Text>
              
              {isRolling ? (
                <View style={styles.rollingPlaceholder}>
                  <ActivityIndicator size="large" color={COLORS.cyan} />
                  <Text style={styles.rollingText}>Rolling physical-grade entropy...</Text>
                </View>
              ) : (
                <TouchableOpacity
                  activeOpacity={0.8}
                  style={styles.passphraseTextContainer}
                  onPress={() => handleCopyToClipboard(currentPassphrase)}>
                  <Text style={styles.passphraseText} selectable={true}>
                    {currentPassphrase || 'Tap Generate below'}
                  </Text>
                  <Text style={styles.tapCopyHint}>📋 Click passphrase to copy</Text>
                </TouchableOpacity>
              )}

              {/* Action Buttons Row */}
              <View style={styles.cardActionsRow}>
                <TouchableOpacity
                  style={[styles.actionBtn, styles.actionBtnOutline]}
                  onPress={handleAutoGenerate}
                  disabled={isRolling}>
                  <Text style={styles.actionBtnOutlineText}>⚡ Re-Roll</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.actionBtn, styles.actionBtnSolid]}
                  onPress={handleSaveToVault}
                  disabled={isRolling || !currentPassphrase}>
                  <Text style={styles.actionBtnSolidText}>💾 Save to Vault</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* VIRTUAL DICE ROLLER VISUALIZATION */}
            <View style={styles.diceSection}>
              <Text style={styles.sectionTitle}>entropy dice rolls</Text>
              <View style={styles.diceContainer}>
                {/* Render the dice dynamically */}
                {currentDiceRolls.map((roll, idx) => {
                  const value = parseInt(roll.charAt(roll.length - 1)) || getSecureDieRoll();
                  return <DynamicDie key={idx} value={value} isRolling={isRolling} />;
                })}
                {currentDiceRolls.length === 0 &&
                  Array.from({ length: wordCount }).map((_, idx) => (
                    <DynamicDie key={idx} value={5} isRolling={false} />
                  ))}
              </View>
            </View>

            {/* STRENGTH / METRIC INFO CARDS */}
            <View style={styles.strengthCard}>
              <View style={styles.metricRow}>
                <View style={styles.metricBlock}>
                  <Text style={styles.metricLabel}>ENTROPY</Text>
                  <Text style={styles.metricValue}>{currentEntropy} bits</Text>
                </View>
                <View style={styles.metricBlock}>
                  <Text style={styles.metricLabel}>STRENGTH</Text>
                  <Text style={[styles.metricValue, { color: currentStrength.color }]}>
                    {currentStrength.label}
                  </Text>
                </View>
              </View>

              {/* Slider rating indicator bar */}
              <View style={styles.strengthBarBg}>
                <View
                  style={[
                    styles.strengthBarFill,
                    {
                      width: `${Math.min(100, (currentEntropy / 120) * 100)}%`,
                      backgroundColor: currentStrength.color,
                    },
                  ]}
                />
              </View>

              <Text style={styles.strengthDesc}>
                🛡️ Guarantees protection for <Text style={styles.boldText}>{currentStrength.desc}</Text>.
                Estimated crack time at 1 trillion attempts/sec: <Text style={[styles.boldText, { color: currentStrength.color }]}>{currentCrackTime}</Text>.
              </Text>
            </View>

            {/* CONFIGURATION OPTIONS PANEL */}
            <View style={styles.configCard}>
              <Text style={styles.configHeader}>Customize Diceware Config</Text>

              {/* Wordlist picker option */}
              <View style={styles.configRow}>
                <Text style={styles.configLabel}>Wordlist Selection</Text>
                <View style={styles.segmentPicker}>
                  <TouchableOpacity
                    style={[styles.segmentBtn, selectedWordlist === 'large' && styles.segmentBtnActive]}
                    onPress={() => handleWordlistChange('large')}>
                    <Text style={[styles.segmentBtnText, selectedWordlist === 'large' && styles.segmentBtnTextActive]}>
                      EFF Long (7.7k)
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.segmentBtn, selectedWordlist === 'short' && styles.segmentBtnActive]}
                    onPress={() => handleWordlistChange('short')}>
                    <Text style={[styles.segmentBtnText, selectedWordlist === 'short' && styles.segmentBtnTextActive]}>
                      EFF Short (1.3k)
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Word count selection */}
              <View style={styles.configRow}>
                <Text style={styles.configLabel}>Number of Words ({wordCount})</Text>
                <View style={styles.counterContainer}>
                  <TouchableOpacity
                    style={styles.counterBtn}
                    onPress={() => handleWordCountChange(wordCount - 1)}>
                    <Text style={styles.counterBtnText}>-</Text>
                  </TouchableOpacity>
                  <Text style={styles.counterValue}>{wordCount}</Text>
                  <TouchableOpacity
                    style={styles.counterBtn}
                    onPress={() => handleWordCountChange(wordCount + 1)}>
                    <Text style={styles.counterBtnText}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Capitalization Style */}
              <View style={styles.configRow}>
                <Text style={styles.configLabel}>Capitalization</Text>
                <View style={styles.segmentPicker}>
                  {(['title', 'lower', 'upper'] as const).map((style) => (
                    <TouchableOpacity
                      key={style}
                      style={[styles.segmentBtn, capitalize === style && styles.segmentBtnActive]}
                      onPress={() => setCapitalize(style)}>
                      <Text style={[styles.segmentBtnText, capitalize === style && styles.segmentBtnTextActive]}>
                        {style.toUpperCase()}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Separators picker */}
              <View style={styles.configRow}>
                <Text style={styles.configLabel}>Word Separator</Text>
                <View style={styles.segmentPicker}>
                  {([
                    { label: 'Hyphen', val: '-' },
                    { label: 'Space', val: ' ' },
                    { label: 'Dot', val: '.' },
                    { label: 'None', val: '' },
                  ] as const).map((item) => (
                    <TouchableOpacity
                      key={item.label}
                      style={[styles.segmentBtn, separator === item.val && styles.segmentBtnActive]}
                      onPress={() => setSeparator(item.val)}>
                      <Text style={[styles.segmentBtnText, separator === item.val && styles.segmentBtnTextActive]}>
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Additional Toggles */}
              <View style={[styles.configRow, styles.configRowSwitch]}>
                <View>
                  <Text style={styles.configLabel}>Include Random Numbers</Text>
                  <Text style={styles.configSublabel}>Appends a secure 2-digit number (e.g. -84)</Text>
                </View>
                <Switch
                  value={includeNumber}
                  onValueChange={setIncludeNumber}
                  trackColor={{ false: '#2C3540', true: COLORS.cyan }}
                  thumbColor={COLORS.text}
                />
              </View>

              <View style={[styles.configRow, styles.configRowSwitch]}>
                <View>
                  <Text style={styles.configLabel}>Include Special Symbols</Text>
                  <Text style={styles.configSublabel}>Appends random security symbol (e.g. !)</Text>
                </View>
                <Switch
                  value={includeSymbol}
                  onValueChange={setIncludeSymbol}
                  trackColor={{ false: '#2C3540', true: COLORS.cyan }}
                  thumbColor={COLORS.text}
                />
              </View>

              {/* Custom Append Suffix */}
              <View style={[styles.configRowVertical, { borderBottomWidth: 0 }]}>
                <View style={styles.configVerticalLabelRow}>
                  <Text style={styles.configLabel}>Custom Append Suffix</Text>
                  <Text style={styles.configSublabel}>Appends custom characters to the end (optional)</Text>
                </View>
                <TextInput
                  style={styles.configTextInput}
                  placeholder="e.g. _2026 or !! (optional)"
                  placeholderTextColor={COLORS.textSecondary}
                  value={customAppend}
                  onChangeText={setCustomAppend}
                />
              </View>
            </View>
          </View>
        )}

        {/* TAB 2: PHYSICAL DICE MANUAL ENTRY */}
        {activeTab === 'manual' && (
          <View style={styles.panel}>
            {/* MANUAL INSTRUCTIONS */}
            <View style={styles.infoBox}>
              <Text style={styles.infoBoxTitle}>🛡️ Truly Random Passphrases</Text>
              <Text style={styles.infoBoxText}>
                For maximum security, roll a real six-sided die in the physical world! Type your rolls on the keypad below.
                {selectedWordlist === 'large' ? ' 5 rolls resolve to 1 word.' : ' 4 rolls resolve to 1 word.'}
              </Text>
            </View>

            {/* CURRENT DICE ROLL SLOTS */}
            <View style={styles.manualRollCard}>
              <Text style={styles.manualRollTitle}>CURRENT ROLL PROGRESS</Text>
              <View style={styles.slotsRow}>
                {Array.from({ length: selectedWordlist === 'large' ? 5 : 4 }).map((_, idx) => {
                  const val = manualInput.charAt(idx);
                  return (
                    <View key={idx} style={[styles.slotBox, val !== '' && styles.slotBoxActive]}>
                      <Text style={styles.slotText}>{val || '?'}</Text>
                    </View>
                  );
                })}
              </View>
              <Text style={styles.slotsSubtext}>
                {manualInput.length} of {selectedWordlist === 'large' ? 5 : 4} rolls typed
              </Text>
            </View>

            {/* DRAFT DISPLAY BOX */}
            <View style={styles.passphraseCard}>
              <Text style={styles.passphraseLabel}>YOUR DRAFT PASSPHRASE ({manualList.length} words)</Text>
              <View style={styles.draftContainer}>
                {manualList.length === 0 ? (
                  <Text style={styles.draftPlaceholderText}>Roll dice and enter numbers below...</Text>
                ) : (
                  <Text style={styles.passphraseText} selectable={true}>
                    {getManualDraft()}
                  </Text>
                )}
              </View>

              {/* Draft actions row */}
              <View style={styles.cardActionsRow}>
                <TouchableOpacity
                  style={[styles.actionBtn, styles.actionBtnOutline]}
                  onPress={() => setManualList([])}
                  disabled={manualList.length === 0}>
                  <Text style={styles.actionBtnOutlineText}>🗑️ Clear Draft</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.actionBtn, styles.actionBtnSolid]}
                  onPress={handleSaveManualDraft}
                  disabled={manualList.length === 0}>
                  <Text style={styles.actionBtnSolidText}>💾 Save Draft</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* 1-6 KEYPAD */}
            <View style={styles.keypadCard}>
              <View style={styles.keypadRow}>
                {[1, 2, 3].map((num) => (
                  <TouchableOpacity
                    key={num}
                    style={styles.keypadBtn}
                    onPress={() => handleKeypadPress(num)}>
                    <Text style={styles.keypadBtnText}>{num}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={styles.keypadRow}>
                {[4, 5, 6].map((num) => (
                  <TouchableOpacity
                    key={num}
                    style={styles.keypadBtn}
                    onPress={() => handleKeypadPress(num)}>
                    <Text style={styles.keypadBtnText}>{num}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* ROLLED WORDS LOG */}
            {manualList.length > 0 && (
              <View style={styles.rolledWordsCard}>
                <Text style={styles.rolledWordsHeader}>Rolled Words Sequence</Text>
                {manualList.map((item, idx) => (
                  <View key={idx} style={styles.rolledWordRow}>
                    <View style={styles.rolledWordLeft}>
                      <Text style={styles.rolledWordRoll}>🎲 {item.roll}</Text>
                      <Text style={styles.rolledWordText}>{item.word}</Text>
                    </View>
                    <TouchableOpacity style={styles.wordDeleteBtn} onPress={() => deleteManualWord(idx)}>
                      <Text style={styles.wordDeleteBtnText}>❌</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}

            {/* Option to change wordlist configuration for manual entry */}
            <View style={styles.configCard}>
              <View style={styles.configRow}>
                <Text style={styles.configLabel}>Wordlist Selection</Text>
                <View style={styles.segmentPicker}>
                  <TouchableOpacity
                    style={[styles.segmentBtn, selectedWordlist === 'large' && styles.segmentBtnActive]}
                    onPress={() => {
                      handleWordlistChange('large');
                      setManualList([]);
                      setManualInput('');
                    }}>
                    <Text style={[styles.segmentBtnText, selectedWordlist === 'large' && styles.segmentBtnTextActive]}>
                      EFF Long (5-Dice)
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.segmentBtn, selectedWordlist === 'short' && styles.segmentBtnActive]}
                    onPress={() => {
                      handleWordlistChange('short');
                      setManualList([]);
                      setManualInput('');
                    }}>
                    <Text style={[styles.segmentBtnText, selectedWordlist === 'short' && styles.segmentBtnTextActive]}>
                      EFF Short (4-Dice)
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </View>
        )}

        {/* TAB 3: SECURE VAULT */}
        {activeTab === 'vault' && isVaultLocked ? (
          <View style={[styles.panel, styles.lockedPanelContainer]}>
            <View style={styles.lockedShieldBox}>
              <Text style={styles.lockedShieldIcon}>🛡️</Text>
              <View style={styles.lockedShieldGlow} />
            </View>
            <Text style={styles.lockedTitle}>DGV SECURE VAULT</Text>
            <Text style={styles.lockedSubtitle}>
              Biometric verification or device passcode is required to decrypt and open the credential vault.
            </Text>
            <TouchableOpacity style={styles.lockedUnlockBtn} onPress={handleUnlockVault}>
              <Text style={styles.lockedUnlockBtnText}>🔓 Tap to Unlock Vault</Text>
            </TouchableOpacity>
          </View>
        ) : activeTab === 'vault' && (
          <View style={styles.panel}>
            {/* VAULT CONTROL HEADER */}
            <View style={styles.vaultHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.vaultTitle}>Your Local Vault</Text>
                <Text style={styles.vaultSubtitle}>Offline, secure local database</Text>
              </View>
              <View style={styles.vaultActionsHeaderRow}>
                <TouchableOpacity style={styles.vaultHeaderActionBtn} onPress={() => setIsManualAddOpen(true)}>
                  <Text style={styles.vaultHeaderActionBtnText}>➕ Add</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.vaultHeaderActionBtn} onPress={() => setIsImportModalOpen(true)}>
                  <Text style={styles.vaultHeaderActionBtnText}>📥 Import</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.vaultHeaderActionBtn, { borderColor: COLORS.cyan }]} onPress={() => setIsExportModalOpen(true)}>
                  <Text style={[styles.vaultHeaderActionBtnText, { color: COLORS.cyan }]}>📤 Export</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* SEARCH BAR */}
            <TextInput
              style={styles.searchBar}
              placeholder="🔍 Search labels, usernames, passwords..."
              placeholderTextColor={COLORS.textSecondary}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />

            {/* VAULT ITEMS LIST */}
            {filteredVault.length === 0 ? (
              <View style={styles.emptyVault}>
                <Text style={styles.emptyVaultIcon}>🔒</Text>
                <Text style={styles.emptyVaultTitle}>No Credentials Found</Text>
                <Text style={styles.emptyVaultText}>
                  {searchQuery ? 'Try adjusting your search criteria' : 'Create a custom entry manually or generate a new key above!'}
                </Text>
              </View>
            ) : (
              filteredVault.map((item) => {
                const isRevealed = revealedIds.has(item.id);
                const strength = getStrengthInfo(item.entropy);

                return (
                  <View key={item.id} style={styles.vaultCard}>
                    {/* Top Row: Label and Date */}
                    <View style={styles.vaultCardHeader}>
                      <View style={{ flex: 1 }}>
                        <View style={styles.labelRow}>
                          <Text style={styles.vaultLabel}>{item.label}</Text>
                          <TouchableOpacity onPress={() => handleStartEdit(item)}>
                            <Text style={styles.editIcon}>✏️</Text>
                          </TouchableOpacity>
                        </View>
                        {item.username ? (
                          <Text style={styles.vaultCardUsername}>👤 {item.username}</Text>
                        ) : null}
                      </View>
                      <Text style={styles.vaultDate}>{new Date(item.timestamp).toLocaleDateString()}</Text>
                    </View>

                    {/* Middle: Secure Passphrase Display */}
                    <View style={styles.vaultPassphraseBox}>
                      <Text style={isRevealed ? styles.vaultPassphraseText : styles.vaultPassphraseHidden}>
                        {isRevealed ? item.passphrase : '•••••••••••••••••••••'}
                      </Text>
                      <TouchableOpacity onPress={() => toggleVisibility(item.id)} style={styles.eyeIconBtn}>
                        <Text style={styles.eyeIconText}>{isRevealed ? '👁️' : '🕶️'}</Text>
                      </TouchableOpacity>
                    </View>

                    {/* Bottom row: Entropy Badge and actions */}
                    <View style={styles.vaultCardFooter}>
                      <View style={[styles.entropyBadge, { backgroundColor: strength.color + '22', borderColor: strength.color }]}>
                        <Text style={[styles.entropyBadgeText, { color: strength.color }]}>
                          {item.entropy} bits ({strength.label})
                        </Text>
                      </View>

                      <View style={styles.footerActions}>
                        <TouchableOpacity
                          style={styles.footerActionBtn}
                          onPress={() => handleCopyToClipboard(item.passphrase)}>
                          <Text style={styles.footerActionBtnText}>📋 Copy</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.footerActionBtn, styles.deleteBtn]}
                          onPress={() => handleDeleteVaultEntry(item.id)}>
                          <Text style={styles.deleteBtnText}>🗑️ Delete</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        )}
      </ScrollView>

      {/* POPUP PROMPT FOR SAVE LABEL */}
      {saveLabelPrompt && (
        <View style={styles.overlayContainer}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Save Passphrase</Text>
            <Text style={styles.modalSubtitle}>Give this passphrase a secure identifier label and optional username</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Label (e.g. Master Gmail Key)"
              placeholderTextColor={COLORS.textSecondary}
              value={customLabel}
              onChangeText={setCustomLabel}
              autoFocus={true}
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Username (optional, e.g. user@gmail.com)"
              placeholderTextColor={COLORS.textSecondary}
              value={customUsername}
              onChangeText={setCustomUsername}
            />
            <View style={styles.modalButtonsRow}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnCancel]}
                onPress={() => setSaveLabelPrompt(false)}>
                <Text style={styles.modalBtnCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalBtn, styles.modalBtnSave]} onPress={confirmSaveToVault}>
                <Text style={styles.modalBtnSaveText}>Secure Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* MANUAL ADD PASSWORD MODAL */}
      {isManualAddOpen && (
        <View style={styles.overlayContainer}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Add Custom Password</Text>
            <Text style={styles.modalSubtitle}>Manually create a credential inside the secure vault</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Label (e.g. Wi-Fi Router Admin)"
              placeholderTextColor={COLORS.textSecondary}
              value={manualAddLabel}
              onChangeText={setManualAddLabel}
              autoFocus={true}
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Username (optional, e.g. admin)"
              placeholderTextColor={COLORS.textSecondary}
              value={manualAddUsername}
              onChangeText={setManualAddUsername}
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Password"
              placeholderTextColor={COLORS.textSecondary}
              secureTextEntry={false}
              value={manualAddPassword}
              onChangeText={setManualAddPassword}
            />
            <View style={styles.modalButtonsRow}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnCancel]}
                onPress={() => setIsManualAddOpen(false)}>
                <Text style={styles.modalBtnCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalBtn, styles.modalBtnSave]} onPress={handleSaveManualAdd}>
                <Text style={styles.modalBtnSaveText}>Secure Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* CREDENTIAL EDITOR MODAL */}
      {editingEntry && (
        <View style={styles.overlayContainer}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Edit Credential</Text>
            <Text style={styles.modalSubtitle}>Modify vault metadata and credentials securely</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Label"
              placeholderTextColor={COLORS.textSecondary}
              value={editLabel}
              onChangeText={setEditLabel}
              autoFocus={true}
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Username (optional)"
              placeholderTextColor={COLORS.textSecondary}
              value={editUsername}
              onChangeText={setEditUsername}
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Password / Passphrase"
              placeholderTextColor={COLORS.textSecondary}
              secureTextEntry={false}
              value={editPassword}
              onChangeText={setEditPassword}
            />
            <View style={styles.modalButtonsRow}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnCancel]}
                onPress={() => setEditingEntry(null)}>
                <Text style={styles.modalBtnCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalBtn, styles.modalBtnSave]} onPress={handleSaveEdit}>
                <Text style={styles.modalBtnSaveText}>Save Changes</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* EXPORT VAULT MODAL */}
      {isExportModalOpen && (
        <View style={styles.overlayContainer}>
          <View style={[styles.modalCard, { width: Math.min(360, SCREEN_WIDTH - 30) }]}>
            <Text style={styles.modalTitle}>Export Credentials</Text>
            <Text style={styles.modalSubtitle}>Backup your local credential database safely</Text>
            
            <View style={styles.segmentPicker}>
              <TouchableOpacity
                style={[styles.segmentBtn, exportMethod === 'encrypted' && styles.segmentBtnActive, !exportMethod && styles.segmentBtnActive]}
                onPress={() => setExportMethod('encrypted')}>
                <Text style={[styles.segmentBtnText, (exportMethod === 'encrypted' || !exportMethod) && styles.segmentBtnTextActive]}>
                  🔐 Encrypted Backup (.DGV)
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.segmentBtn, exportMethod === 'plaintext' && styles.segmentBtnActive]}
                onPress={() => setExportMethod('plaintext')}>
                <Text style={[styles.segmentBtnText, exportMethod === 'plaintext' && styles.segmentBtnTextActive]}>
                  ⚠️ Plaintext Audit (.TXT)
                </Text>
              </TouchableOpacity>
            </View>

            {(exportMethod === 'encrypted' || !exportMethod) ? (
              <View style={styles.exportModalContentBox}>
                <Text style={styles.exportDescText}>
                  Protects backups utilizing pure-JS counter-mode stream encryption. Requires a custom Master Passphrase to recover.
                </Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Create Backup Master Passphrase"
                  placeholderTextColor={COLORS.textSecondary}
                  secureTextEntry={true}
                  value={exportPassphrase}
                  onChangeText={setExportPassphrase}
                />
                <TouchableOpacity style={[styles.modalBtn, styles.modalBtnSave, { flex: 0, width: '100%', marginTop: 8 }]} onPress={handleExecuteEncryptedExport}>
                  <Text style={styles.modalBtnSaveText}>🔐 Export Encrypted File</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.exportModalContentBox}>
                <View style={styles.warningAlertBox}>
                  <Text style={styles.warningAlertTitle}>🚨 CRITICAL RISK WARNING</Text>
                  <Text style={styles.warningAlertText}>
                    You are exporting your credentials as a plaintext .txt file. All passwords will be readable by anyone who opens this document.
                  </Text>
                </View>
                <TouchableOpacity style={[styles.modalBtn, styles.deleteBtn, { width: '100%', marginTop: 8 }]} onPress={handleExecutePlaintextExport}>
                  <Text style={styles.deleteBtnText}>⚠️ I Understand, Export Plaintext</Text>
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity
              style={[styles.modalBtn, styles.modalBtnCancel, { flex: 0, marginTop: 4 }]}
              onPress={() => {
                setIsExportModalOpen(false);
                setExportMethod(null);
                setExportPassphrase('');
              }}>
              <Text style={styles.modalBtnCancelText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* IMPORT VAULT MODAL */}
      {isImportModalOpen && (
        <View style={styles.overlayContainer}>
          <View style={[styles.modalCard, { width: Math.min(360, SCREEN_WIDTH - 30) }]}>
            <Text style={styles.modalTitle}>Import Backup</Text>
            <Text style={styles.modalSubtitle}>Load credentials from backup files or strings</Text>

            {!isImportPassphraseRequired ? (
              <>
                <View style={styles.segmentPicker}>
                  <TouchableOpacity
                    style={[styles.segmentBtn, importMethod === 'file' && styles.segmentBtnActive, !importMethod && styles.segmentBtnActive]}
                    onPress={() => setImportMethod('file')}>
                    <Text style={[styles.segmentBtnText, (importMethod === 'file' || !importMethod) && styles.segmentBtnTextActive]}>
                      📁 Select File
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.segmentBtn, importMethod === 'paste' && styles.segmentBtnActive]}
                    onPress={() => setImportMethod('paste')}>
                    <Text style={[styles.segmentBtnText, importMethod === 'paste' && styles.segmentBtnTextActive]}>
                      📋 Paste String
                    </Text>
                  </TouchableOpacity>
                </View>

                {(importMethod === 'file' || !importMethod) ? (
                  <View style={styles.importContentBox}>
                    <Text style={styles.exportDescText}>
                      Pick a `.dgv` or `.json` backup file from your local storage to restore your vault.
                    </Text>
                    <TouchableOpacity style={[styles.modalBtn, styles.modalBtnSave, { flex: 0, width: '100%', marginTop: 8 }]} onPress={handleImportFile}>
                      <Text style={styles.modalBtnSaveText}>📁 Browse Backup File</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={styles.importContentBox}>
                    <Text style={styles.exportDescText}>
                      Paste the raw encrypted backup stream or plaintext backup JSON string:
                    </Text>
                    <TextInput
                      style={[styles.modalInput, { height: 100, textAlignVertical: 'top' }]}
                      placeholder="Paste backup data here..."
                      placeholderTextColor={COLORS.textSecondary}
                      multiline={true}
                      value={importPayload}
                      onChangeText={setImportPayload}
                    />
                    <TouchableOpacity
                      style={[styles.modalBtn, styles.modalBtnSave, { flex: 0, width: '100%', marginTop: 8 }]}
                      onPress={() => handleProcessImportPayload(importPayload)}>
                      <Text style={styles.modalBtnSaveText}>⚡ Import Copied String</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </>
            ) : (
              <View style={styles.importContentBox}>
                <View style={[styles.warningAlertBox, { borderColor: COLORS.cyan, backgroundColor: 'rgba(102, 252, 241, 0.05)' }]}>
                  <Text style={[styles.warningAlertTitle, { color: COLORS.cyan }]}>🔐 Backup Encrypted</Text>
                  <Text style={styles.warningAlertText}>
                    This backup is securely encrypted. Please enter the Master Passphrase used when creating it to unlock the data.
                  </Text>
                </View>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Enter Master Passphrase"
                  placeholderTextColor={COLORS.textSecondary}
                  secureTextEntry={true}
                  value={importPassphrase}
                  onChangeText={setImportPassphrase}
                  autoFocus={true}
                />
                <TouchableOpacity
                  style={[styles.modalBtn, styles.modalBtnSave, { flex: 0, width: '100%', marginTop: 8 }]}
                  onPress={() => handleProcessImportPayload(importedDataTemp, importPassphrase)}>
                  <Text style={styles.modalBtnSaveText}>🔓 Decrypt & Merge Vault</Text>
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity
              style={[styles.modalBtn, styles.modalBtnCancel, { flex: 0, marginTop: 4 }]}
              onPress={() => {
                setIsImportModalOpen(false);
                setImportMethod(null);
                setImportPayload('');
                setImportPassphrase('');
                setIsImportPassphraseRequired(false);
                setImportedDataTemp('');
              }}>
              <Text style={styles.modalBtnCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* COPY TO CLIPBOARD NOTIFICATION BANNER */}
      {copyFeedback && (
        <View style={styles.toast}>
          <Text style={styles.toastText}>🛡️ Passphrase copied securely to Clipboard!</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

// PREMIUM STYLESHEET
const styles = StyleSheet.create({
  appContainer: {
    flex: 1,
    backgroundColor: COLORS.bg,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 8 : 0,
  },
  header: {
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    alignItems: 'center',
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoIcon: {
    fontSize: 22,
    marginRight: 8,
  },
  logoText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: COLORS.text,
    letterSpacing: 2,
  },
  glowingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.cyan,
    marginLeft: 6,
    shadowColor: COLORS.cyan,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 5,
    elevation: 3,
  },
  headerSubtitle: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 4,
    letterSpacing: 1,
  },
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    marginHorizontal: 16,
    marginTop: 16,
    padding: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 13,
    alignItems: 'center',
    borderRadius: 8,
  },
  activeTabButton: {
    backgroundColor: COLORS.border,
  },
  tabButtonText: {
    color: COLORS.textSecondary,
    fontWeight: '600',
    fontSize: 15,
  },
  activeTabButtonText: {
    color: COLORS.cyan,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 40,
    alignItems: 'center',
  },
  panel: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: 16,
  },
  passphraseCard: {
    backgroundColor: COLORS.card,
    padding: 20,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    width: '100%',
  },
  passphraseLabel: {
    fontSize: 10,
    fontWeight: 'bold',
    color: COLORS.cyan,
    letterSpacing: 1.5,
    marginBottom: 10,
  },
  passphraseTextContainer: {
    backgroundColor: COLORS.bg,
    padding: 20,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    minHeight: 90,
    justifyContent: 'center',
    alignItems: 'center',
  },
  passphraseText: {
    color: COLORS.text,
    fontSize: 20,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    textAlign: 'center',
    lineHeight: 27,
  },
  tapCopyHint: {
    color: COLORS.textSecondary,
    fontSize: 11,
    marginTop: 8,
  },
  rollingPlaceholder: {
    height: 80,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  rollingText: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  cardActionsRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnOutline: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  actionBtnOutlineText: {
    color: COLORS.text,
    fontWeight: 'bold',
    fontSize: 15,
  },
  actionBtnSolid: {
    backgroundColor: COLORS.cyan,
  },
  actionBtnSolidText: {
    color: COLORS.bg,
    fontWeight: 'bold',
    fontSize: 15,
  },
  diceSection: {
    alignItems: 'center',
    marginVertical: 10,
  },
  sectionTitle: {
    fontSize: 10,
    fontWeight: 'bold',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 1.5,
    marginBottom: 12,
  },
  diceContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  die: {
    width: 44,
    height: 44,
    borderRadius: 8,
    borderWidth: 2,
    backgroundColor: COLORS.card,
    position: 'relative',
    shadowColor: COLORS.cyan,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 2,
  },
  dieDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    position: 'absolute',
  },
  strengthCard: {
    backgroundColor: COLORS.card,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    width: '100%',
  },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  metricBlock: {
    gap: 4,
  },
  metricLabel: {
    fontSize: 10,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  metricValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: COLORS.text,
  },
  strengthBarBg: {
    height: 6,
    backgroundColor: COLORS.bg,
    borderRadius: 3,
    width: '100%',
    marginBottom: 12,
    overflow: 'hidden',
  },
  strengthBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  strengthDesc: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  boldText: {
    fontWeight: 'bold',
    color: COLORS.text,
  },
  configCard: {
    backgroundColor: COLORS.card,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    width: '100%',
  },
  configHeader: {
    color: COLORS.text,
    fontWeight: 'bold',
    fontSize: 15,
    marginBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingBottom: 8,
  },
  configRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  configRowSwitch: {
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  configRowVertical: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 8,
  },
  configVerticalLabelRow: {
    gap: 2,
  },
  configTextInput: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    color: COLORS.text,
    fontSize: 14,
    width: '100%',
  },
  configLabel: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  configSublabel: {
    color: COLORS.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  segmentPicker: {
    flexDirection: 'row',
    backgroundColor: COLORS.bg,
    padding: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  segmentBtn: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 6,
    alignItems: 'center',
  },
  segmentBtnActive: {
    backgroundColor: COLORS.border,
  },
  segmentBtnText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  segmentBtnTextActive: {
    color: COLORS.cyan,
  },
  counterContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 2,
  },
  counterBtn: {
    width: 32,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterBtnText: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: 'bold',
  },
  counterValue: {
    color: COLORS.cyan,
    fontSize: 15,
    fontWeight: 'bold',
    paddingHorizontal: 12,
  },
  // TAB 2 STYLES
  infoBox: {
    backgroundColor: 'rgba(102, 252, 241, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(102, 252, 241, 0.2)',
    padding: 16,
    borderRadius: 12,
    width: '100%',
  },
  infoBoxTitle: {
    color: COLORS.cyan,
    fontWeight: 'bold',
    fontSize: 14,
    marginBottom: 6,
  },
  infoBoxText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  manualRollCard: {
    backgroundColor: COLORS.card,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    width: '100%',
    alignItems: 'center',
  },
  manualRollTitle: {
    fontSize: 10,
    color: COLORS.textSecondary,
    fontWeight: 'bold',
    letterSpacing: 1.5,
    marginBottom: 12,
  },
  slotsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  slotBox: {
    width: 44,
    height: 44,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bg,
  },
  slotBoxActive: {
    borderColor: COLORS.cyan,
  },
  slotText: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: 'bold',
  },
  slotsSubtext: {
    color: COLORS.textSecondary,
    fontSize: 11,
    marginTop: 10,
  },
  draftContainer: {
    backgroundColor: COLORS.bg,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    minHeight: 60,
    justifyContent: 'center',
    alignItems: 'center',
  },
  draftPlaceholderText: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  keypadCard: {
    width: '100%',
    gap: 12,
    marginVertical: 10,
  },
  keypadRow: {
    flexDirection: 'row',
    gap: 12,
  },
  keypadBtn: {
    flex: 1,
    height: 60,
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keypadBtnText: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: 'bold',
  },
  rolledWordsCard: {
    backgroundColor: COLORS.card,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    width: '100%',
  },
  rolledWordsHeader: {
    color: COLORS.text,
    fontWeight: 'bold',
    fontSize: 14,
    marginBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingBottom: 6,
  },
  rolledWordRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.bg,
  },
  rolledWordLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rolledWordRoll: {
    color: COLORS.textSecondary,
    fontFamily: 'monospace',
    fontSize: 13,
  },
  rolledWordText: {
    color: COLORS.cyan,
    fontWeight: 'bold',
    fontSize: 15,
  },
  wordDeleteBtn: {
    padding: 4,
  },
  wordDeleteBtnText: {
    fontSize: 12,
  },
  // TAB 3 STYLES
  vaultHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
  },
  vaultTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: 'bold',
  },
  vaultSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  exportBtn: {
    backgroundColor: 'rgba(102, 252, 241, 0.1)',
    borderWidth: 1,
    borderColor: COLORS.cyan,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  exportBtnText: {
    color: COLORS.cyan,
    fontWeight: 'bold',
    fontSize: 12,
  },
  searchBar: {
    width: '100%',
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 16,
    color: COLORS.text,
    fontSize: 14,
  },
  emptyVault: {
    backgroundColor: COLORS.card,
    padding: 40,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    width: '100%',
    marginVertical: 10,
  },
  emptyVaultIcon: {
    fontSize: 32,
    marginBottom: 12,
  },
  emptyVaultTitle: {
    color: COLORS.text,
    fontWeight: 'bold',
    fontSize: 16,
    marginBottom: 4,
  },
  emptyVaultText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  vaultCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 16,
    width: '100%',
  },
  vaultCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  vaultLabel: {
    color: COLORS.text,
    fontWeight: 'bold',
    fontSize: 16,
  },
  editIcon: {
    fontSize: 12,
  },
  renameInput: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 6,
    color: COLORS.text,
    fontSize: 14,
    paddingVertical: 4,
    paddingHorizontal: 8,
    width: 150,
  },
  vaultDate: {
    color: COLORS.textSecondary,
    fontSize: 11,
  },
  vaultPassphraseBox: {
    backgroundColor: COLORS.bg,
    padding: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  vaultPassphraseText: {
    color: COLORS.text,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    fontSize: 15,
    flex: 1,
    flexWrap: 'wrap',
  },
  vaultPassphraseHidden: {
    color: COLORS.textSecondary,
    letterSpacing: 2,
    fontSize: 14,
    flex: 1,
  },
  eyeIconBtn: {
    paddingLeft: 10,
  },
  eyeIconText: {
    fontSize: 14,
  },
  vaultCardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  entropyBadge: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  entropyBadgeText: {
    fontSize: 11,
    fontWeight: 'bold',
  },
  footerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  footerActionBtn: {
    backgroundColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
  },
  footerActionBtnText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
  },
  deleteBtn: {
    backgroundColor: 'rgba(231, 76, 60, 0.1)',
    borderWidth: 1,
    borderColor: COLORS.red,
  },
  deleteBtnText: {
    color: COLORS.red,
    fontSize: 13,
    fontWeight: '600',
  },
  // OVERLAY / MODAL
  overlayContainer: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(5, 6, 8, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 999,
  },
  modalCard: {
    width: Math.min(320, SCREEN_WIDTH - 40),
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 20,
    gap: 12,
    shadowColor: COLORS.cyan,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: 'bold',
  },
  modalSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 16,
  },
  modalInput: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    padding: 12,
    color: COLORS.text,
    fontSize: 14,
  },
  modalButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  modalBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  modalBtnCancel: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modalBtnCancelText: {
    color: COLORS.text,
    fontWeight: 'bold',
    fontSize: 15,
  },
  modalBtnSave: {
    backgroundColor: COLORS.cyan,
  },
  modalBtnSaveText: {
    color: COLORS.bg,
    fontWeight: 'bold',
    fontSize: 15,
  },
  // TOAST
  toast: {
    position: 'absolute',
    bottom: 30,
    alignSelf: 'center',
    backgroundColor: COLORS.cyan,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 24,
    shadowColor: COLORS.cyan,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 5,
    zIndex: 1000,
  },
  toastText: {
    color: COLORS.bg,
    fontWeight: 'bold',
    fontSize: 13,
  },
  // NEW DGV UPGRADE STYLES
  lockedPanelContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 24,
    gap: 20,
    width: '100%',
  },
  lockedShieldBox: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    width: 100,
    height: 100,
  },
  lockedShieldIcon: {
    fontSize: 64,
    zIndex: 2,
  },
  lockedShieldGlow: {
    position: 'absolute',
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(102, 252, 241, 0.15)',
    shadowColor: COLORS.cyan,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 30,
    elevation: 10,
    zIndex: 1,
  },
  lockedTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: 'bold',
    letterSpacing: 2,
    textAlign: 'center',
  },
  lockedSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 280,
  },
  lockedUnlockBtn: {
    backgroundColor: 'rgba(102, 252, 241, 0.1)',
    borderWidth: 2,
    borderColor: COLORS.cyan,
    borderRadius: 24,
    paddingVertical: 12,
    paddingHorizontal: 30,
    marginTop: 10,
    shadowColor: COLORS.cyan,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 4,
  },
  lockedUnlockBtnText: {
    color: COLORS.cyan,
    fontWeight: 'bold',
    fontSize: 15,
    letterSpacing: 1,
  },
  vaultActionsHeaderRow: {
    flexDirection: 'row',
    gap: 8,
  },
  vaultHeaderActionBtn: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
    borderRadius: 8,
    paddingVertical: 9,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  vaultHeaderActionBtnText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: 'bold',
  },
  vaultCardUsername: {
    color: COLORS.cyan,
    fontSize: 12,
    marginTop: 4,
    fontWeight: '600',
  },
  exportModalContentBox: {
    width: '100%',
    gap: 12,
  },
  exportDescText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'left',
  },
  warningAlertBox: {
    backgroundColor: 'rgba(231, 76, 60, 0.08)',
    borderWidth: 1,
    borderColor: COLORS.red,
    borderRadius: 10,
    padding: 14,
    gap: 6,
    width: '100%',
  },
  warningAlertTitle: {
    color: COLORS.red,
    fontWeight: 'bold',
    fontSize: 13,
    letterSpacing: 0.5,
  },
  warningAlertText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    lineHeight: 16,
  },
  importContentBox: {
    width: '100%',
    gap: 12,
  },
});
