import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Pressable, ScrollView,
  StatusBar, StyleSheet, Text, TextInput, ToastAndroid, View, type TextInputProps,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import {
  addVariant, formatPesos, prepareInventory, readInventory, recordSale, renameProduct, restock, updateVariant,
  type Product, type Variant,
} from './inventory';

const tabs = ['Disponibles', 'Agotados', 'Ventas'] as const;
type Tab = typeof tabs[number];
type Snapshot = Awaited<ReturnType<typeof readInventory>>;
type Form =
  | { kind: 'new'; product?: Product }
  | { kind: 'rename'; product: Product }
  | { kind: 'sale' | 'restock' | 'edit'; variant: Variant };

const dateTime = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' });

export default function App() {
  const [databaseError, setDatabaseError] = useState('');
  const [attempt, setAttempt] = useState(0);

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" backgroundColor={color.paper} />
      {databaseError ? (
        <SafeAreaView style={[styles.screen, styles.center]}>
          <Text accessibilityRole="alert" style={styles.error}>{databaseError}</Text>
          <Button label="Reintentar" onPress={() => { setDatabaseError(''); setAttempt(attempt + 1); }} />
        </SafeAreaView>
      ) : (
        <SQLiteProvider key={attempt} databaseName="inventario-goji.db" onInit={prepareInventory}
          onError={() => setDatabaseError('No se pudo abrir el inventario del celular.')}>
          <Inventory />
        </SQLiteProvider>
      )}
    </SafeAreaProvider>
  );
}

function Inventory() {
  const db = useSQLiteContext();
  const [data, setData] = useState<Snapshot>();
  const [tab, setTab] = useState<Tab>('Disponibles');
  const [filter, setFilter] = useState('');
  const [form, setForm] = useState<Form>();
  const [loadError, setLoadError] = useState(false);

  async function refresh() {
    try {
      setData(await readInventory(db));
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }

  useEffect(() => {
    let active = true;
    readInventory(db).then((snapshot) => { if (active) setData(snapshot); })
      .catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, [db]);

  if (!data || loadError) {
    return (
      <SafeAreaView style={[styles.screen, styles.center]}>
        {loadError ? <>
          <Text accessibilityRole="alert" style={styles.error}>No se pudo cargar el inventario.</Text>
          <Button label="Reintentar" onPress={() => void refresh()} />
        </> : <>
          <ActivityIndicator color={color.accent} />
          <Text accessibilityLiveRegion="polite" style={styles.detail}>Cargando inventario…</Text>
        </>}
      </SafeAreaView>
    );
  }

  const units = data.variants.reduce((total, variant) => total + variant.quantity, 0);
  const value = data.variants.reduce((total, variant) => total + BigInt(variant.quantity) * BigInt(variant.price), 0n);
  const search = filter.trim().toLocaleLowerCase('es-CO');
  const matches = (product: string, variant: string) => `${product} ${variant}`.toLocaleLowerCase('es-CO').includes(search);
  const visibleByProduct = new Map<number, Variant[]>();
  for (const variant of data.variants) {
    const inTab = tab === 'Disponibles' ? variant.quantity > 0 : variant.quantity === 0;
    if (!inTab || !matches(variant.product, variant.name)) continue;
    const group = visibleByProduct.get(variant.productId) ?? [];
    group.push(variant);
    visibleByProduct.set(variant.productId, group);
  }
  const visibleProducts = data.products.filter((product) => visibleByProduct.has(product.id));

  const header = (
    <View style={styles.listHeader}>
      {tab === 'Disponibles' && <View style={styles.summary}>
        <View style={styles.summaryValue}>
          <Text style={styles.summaryLabel}>Valor en inventario</Text>
          <Text style={styles.summaryNumber}>{formatPesos(value)}</Text>
        </View>
        <View style={styles.summaryCount}>
          <Text style={styles.summaryLabel}>En stock</Text>
          <Text style={styles.unitsNumber}>{units.toLocaleString('es-CO')} {units === 1 ? 'unidad' : 'unidades'}</Text>
        </View>
      </View>}
      <InventoryInput value={filter} onChangeText={setFilter} returnKeyType="search"
        placeholder={tab === 'Ventas' ? 'Buscar en ventas' : 'Buscar producto o versión'}
        accessibilityLabel={tab === 'Ventas' ? 'Buscar en ventas' : 'Buscar producto o versión'} />
    </View>
  );

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.masthead}>
        <View style={styles.headingRow}>
          <Text accessibilityRole="header" style={styles.title}>Gojintory</Text>
          <Button label="Nuevo producto" onPress={() => setForm({ kind: 'new' })} />
        </View>
        <ScrollView horizontal contentContainerStyle={styles.tabs} accessibilityRole="tablist">
          {tabs.map((name) => <InventoryTab key={name} name={name} selected={tab === name}
            onPress={() => { if (name !== tab) { setFilter(''); setTab(name); } }} />)}
        </ScrollView>
      </View>
      {tab === 'Ventas' ? (
        <FlatList key="sales" data={data.sales.filter((sale) => matches(sale.product, sale.variant))}
          keyExtractor={(sale) => String(sale.id)} ListHeaderComponent={header} keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          ListEmptyComponent={<Empty>{search ? 'No hay ventas que coincidan.' : 'Todavía no has registrado ventas.'}</Empty>}
          renderItem={({ item }) => (
            <View style={styles.saleRow}>
              <Text style={styles.detail}>{dateTime.format(item.createdAt)}</Text>
              <Text style={styles.variant}>{item.product} · {item.variant}</Text>
              <View style={styles.headingRow}>
                <Text style={styles.detail}>{item.quantity} × {formatPesos(item.price)}</Text>
                <Text style={styles.amount}>{formatPesos(item.price * item.quantity)}</Text>
              </View>
            </View>
          )} />
      ) : (
        <FlatList key={tab} data={visibleProducts} keyExtractor={(product) => String(product.id)}
          ListHeaderComponent={header} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}
          ListEmptyComponent={<Empty>{search ? 'No hay productos que coincidan.' : tab === 'Agotados'
            ? 'No hay versiones agotadas.' : data.products.length === 0 ? 'Agrega un producto para empezar.'
              : 'No quedan unidades disponibles. Puedes reponerlas desde Agotados.'}</Empty>}
          renderItem={({ item: product }) => (
            <View style={styles.productGroup}>
              <View style={[styles.headingRow, styles.productHeader]}>
                <Text accessibilityRole="header" style={styles.product}>{product.name}</Text>
                <Button subtle label="Renombrar" accessibilityLabel={`Renombrar ${product.name}`}
                  onPress={() => setForm({ kind: 'rename', product })} />
              </View>
              {visibleByProduct.get(product.id)?.map((variant) => (
                <View key={variant.id} style={styles.variantRow}>
                  <View style={styles.headingRow}>
                    <Text style={styles.variant}>{variant.name}</Text>
                    <Text style={[styles.stock, variant.quantity === 0 && styles.outOfStock]}>
                      {variant.quantity === 0 ? 'Sin stock' : `${variant.quantity.toLocaleString('es-CO')} ${variant.quantity === 1 ? 'unidad' : 'unidades'}`}
                    </Text>
                  </View>
                  <View style={styles.headingRow}>
                    <Text style={styles.detail}>{formatPesos(variant.price)} por unidad</Text>
                    <Text style={styles.detail}>Total <Text style={styles.amount}>{formatPesos(variant.price * variant.quantity)}</Text></Text>
                  </View>
                  <View style={styles.actions}>
                    {variant.quantity > 0 && <Button label="Vender" accessibilityLabel={`Vender ${product.name}, ${variant.name}`}
                      onPress={() => setForm({ kind: 'sale', variant })} />}
                    <Button subtle={variant.quantity > 0} label="Reponer" accessibilityLabel={`Reponer ${product.name}, ${variant.name}`}
                      onPress={() => setForm({ kind: 'restock', variant })} />
                    <Button subtle label="Editar" accessibilityLabel={`Editar ${product.name}, ${variant.name}`}
                      onPress={() => setForm({ kind: 'edit', variant })} />
                  </View>
                </View>
              ))}
              <View style={styles.productFooter}>
                <Button subtle label="Agregar versión" accessibilityLabel={`Agregar versión a ${product.name}`}
                  onPress={() => setForm({ kind: 'new', product })} />
              </View>
            </View>
          )} />
      )}
      {form && <InventoryForm form={form} onClose={() => setForm(undefined)} onSaved={() => {
        if (form.kind === 'sale') ToastAndroid.show('Venta registrada', ToastAndroid.SHORT);
        if (form.kind === 'restock') ToastAndroid.show('Existencias actualizadas', ToastAndroid.SHORT);
        setForm(undefined);
        void refresh();
      }} />}
    </SafeAreaView>
  );
}

function InventoryForm({ form, onClose, onSaved }: { form: Form; onClose: () => void; onSaved: () => void }) {
  const db = useSQLiteContext();
  const [product, setProduct] = useState(form.kind === 'rename' ? form.product.name : '');
  const [name, setName] = useState(form.kind === 'edit' ? form.variant.name : '');
  const [price, setPrice] = useState(form.kind === 'edit' ? String(form.variant.price) : '');
  const [quantity, setQuantity] = useState(form.kind === 'new' ? '0' : '1');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const saving = useRef(false);
  const title = {
    new: form.kind === 'new' && form.product ? 'Nueva versión' : 'Nuevo producto',
    rename: 'Renombrar producto', sale: 'Registrar venta', restock: 'Reponer unidades', edit: 'Editar versión',
  }[form.kind];
  const numeric = form.kind === 'sale' || form.kind === 'restock';
  const saleUnits = /^\d+$/.test(quantity.trim()) ? Number(quantity) : 0;

  async function submit() {
    if (saving.current) return;
    saving.current = true;
    setPending(true);
    setError('');
    try {
      switch (form.kind) {
        case 'new': await addVariant(db, { productId: form.product?.id, product,
          name: form.product ? name : name.trim() || 'Única', quantity, price }); break;
        case 'rename': await renameProduct(db, form.product.id, product); break;
        case 'edit': await updateVariant(db, form.variant.id, { name, price }); break;
        case 'sale': await recordSale(db, form.variant.id, quantity); break;
        case 'restock': await restock(db, form.variant.id, quantity); break;
      }
      onSaved();
    } catch (failure) {
      setError(failure instanceof Error && !/SQLite|NativeDatabase|Exception/.test(failure.message)
        ? failure.message : 'No se pudo guardar. Vuelve a intentarlo.');
      setPending(false);
      saving.current = false;
    }
  }

  return (
    <Modal visible transparent onRequestClose={() => { if (!saving.current) onClose(); }}>
      <KeyboardAvoidingView style={styles.overlay} behavior="height">
        <SafeAreaView edges={['bottom']} style={styles.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            {'variant' in form && <Text style={styles.detail}>{form.variant.product} · {form.variant.name}</Text>}
            {form.kind === 'new' && form.product && <Text style={styles.detail}>{form.product.name}</Text>}
            {((form.kind === 'new' && !form.product) || form.kind === 'rename') &&
              <Field label="Nombre del producto" value={product} onChange={setProduct} editable={!pending} />}
            {(form.kind === 'new' || form.kind === 'edit') && <>
              <Field label="Nombre de la versión" placeholder={form.kind === 'new' && !form.product ? 'Única' : undefined}
                value={name} onChange={setName} editable={!pending} />
              <Field label="Precio por unidad (COP)" value={price} onChange={setPrice} numeric editable={!pending} />
            </>}
            {(form.kind === 'new' || numeric) && <Field label={form.kind === 'new' ? 'Unidades iniciales' : form.kind === 'sale' ? 'Unidades vendidas' : 'Unidades a reponer'}
              value={quantity} onChange={setQuantity} numeric editable={!pending} />}
            {form.kind === 'sale' && <View style={[styles.headingRow, styles.saleSummary]}>
              <Text style={styles.detail}>En stock: {form.variant.quantity.toLocaleString('es-CO')}</Text>
              {saleUnits >= 1 && saleUnits <= form.variant.quantity &&
                <Text style={styles.amount}>Total de la venta {formatPesos(saleUnits * form.variant.price)}</Text>}
            </View>}
            {error !== '' && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            <View style={styles.actions}>
              <Button subtle disabled={pending} label="Cancelar" onPress={onClose} />
              <Button disabled={pending} label={pending ? 'Guardando…' : form.kind === 'sale' ? 'Confirmar venta' : 'Guardar'} onPress={() => void submit()} />
            </View>
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Button({ label, accessibilityLabel, onPress, subtle, disabled }: {
  label: string; accessibilityLabel?: string; onPress: () => void; subtle?: boolean; disabled?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} style={({ pressed }) => [
        styles.button, subtle && styles.subtleButton, pressed && (subtle ? styles.subtlePressed : styles.buttonPressed),
        focused && (subtle ? styles.controlFocus : styles.primaryFocus), disabled && styles.buttonDisabled,
      ]}>
      <Text style={[styles.buttonText, subtle && styles.subtleText]}>{label}</Text>
    </Pressable>
  );
}

function InventoryTab({ name, selected, onPress }: { name: Tab; selected: boolean; onPress: () => void }) {
  const [focused, setFocused] = useState(false);

  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected }} onPress={onPress}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} style={({ pressed }) => [
        styles.tab, selected && styles.selectedTab, pressed && styles.subtlePressed, focused && styles.controlFocus,
      ]}>
      <Text style={[styles.tabText, selected && styles.selectedTabText]}>{name}</Text>
    </Pressable>
  );
}

function InventoryInput(props: TextInputProps) {
  const [focused, setFocused] = useState(false);
  return <TextInput {...props} style={[styles.input, focused && styles.inputFocus]}
    placeholderTextColor={color.muted} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />;
}

function Field({ label, placeholder, value, onChange, numeric, editable }: {
  label: string; placeholder?: string; value: string; onChange: (value: string) => void; numeric?: boolean; editable: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <InventoryInput accessibilityLabel={label} value={value} onChangeText={onChange} editable={editable}
        placeholder={placeholder} keyboardType={numeric ? 'number-pad' : 'default'}
        maxLength={numeric ? 12 : 100} selectTextOnFocus={numeric} />
    </View>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <View style={styles.empty}><Text style={styles.detail}>{children}</Text></View>;
}

const color = {
  paper: '#FCF9F2', white: '#FFFEFA', ink: '#27231F', muted: '#645950', accent: '#8D2F41',
  accentDark: '#692231', line: '#D9CFC0', inputLine: '#8B7C6E', wash: '#F1E8D9', danger: '#942C26',
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.paper },
  center: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  masthead: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 18, paddingTop: 8, borderBottomWidth: 1, borderBottomColor: color.line },
  list: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 18, paddingBottom: 28 },
  listHeader: { paddingTop: 14, gap: 16, paddingBottom: 16 },
  headingRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 12, rowGap: 5 },
  title: { color: color.ink, fontFamily: 'serif', fontSize: 27, fontWeight: '700', flexShrink: 1 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 20, rowGap: 10, alignItems: 'baseline', paddingVertical: 5 },
  summaryValue: { flexShrink: 1, gap: 1 },
  summaryCount: { flexShrink: 1, gap: 4 },
  summaryLabel: { color: color.muted, fontSize: 14 },
  summaryNumber: { color: color.ink, fontFamily: 'serif', fontSize: 33, fontWeight: '700', fontVariant: ['tabular-nums'] },
  unitsNumber: { color: color.ink, fontSize: 17, fontWeight: '600', fontVariant: ['tabular-nums'] },
  tabs: { flexGrow: 1, marginTop: 8 },
  tab: { flexGrow: 1, minWidth: 44, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 9, paddingVertical: 6, borderWidth: 2, borderColor: 'transparent' },
  selectedTab: { borderBottomColor: color.accent },
  tabText: { color: color.muted, fontSize: 14, textAlign: 'center' },
  selectedTabText: { color: color.accent, fontWeight: '700' },
  input: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: color.white, borderColor: color.inputLine, borderWidth: 1, borderRadius: 5, color: color.ink, fontSize: 16 },
  inputFocus: { borderColor: color.accent, borderWidth: 2, paddingHorizontal: 11, paddingVertical: 7 },
  productGroup: { marginBottom: 12 },
  productHeader: { backgroundColor: color.wash, paddingHorizontal: 10, paddingVertical: 2 },
  productFooter: { paddingHorizontal: 2 },
  product: { flexShrink: 1, color: color.ink, fontSize: 19, fontWeight: '700' },
  variantRow: { borderBottomWidth: 1, borderColor: color.line, paddingHorizontal: 10, paddingTop: 12, paddingBottom: 8, gap: 7 },
  variant: { flexShrink: 1, color: color.ink, fontWeight: '700', fontSize: 16 },
  stock: { color: color.ink, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'], flexShrink: 1 },
  outOfStock: { color: color.danger },
  saleRow: { borderBottomWidth: 1, borderColor: color.line, paddingHorizontal: 4, paddingVertical: 14, gap: 5 },
  saleSummary: { paddingVertical: 12, borderTopWidth: 1, borderBottomWidth: 1, borderColor: color.line },
  detail: { color: color.muted, fontSize: 14, flexShrink: 1 },
  amount: { color: color.ink, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'], flexShrink: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  button: { minWidth: 44, minHeight: 48, maxWidth: '100%', alignSelf: 'flex-start', alignItems: 'center', justifyContent: 'center', backgroundColor: color.accent, borderWidth: 2, borderColor: 'transparent', borderRadius: 5, paddingHorizontal: 10, paddingVertical: 4 },
  buttonText: { color: color.white, fontWeight: '700', fontSize: 14, textAlign: 'center' },
  subtleButton: { backgroundColor: 'transparent' },
  subtleText: { color: color.accentDark },
  buttonPressed: { backgroundColor: color.accentDark },
  subtlePressed: { backgroundColor: color.wash },
  primaryFocus: { borderColor: color.white, backgroundColor: color.accentDark },
  controlFocus: { borderColor: color.accent },
  buttonDisabled: { opacity: 0.66 },
  empty: { paddingVertical: 18, borderTopWidth: 1, borderColor: color.line },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#27231F99' },
  sheet: { backgroundColor: color.paper, width: '100%', maxWidth: 640, alignSelf: 'center', borderTopLeftRadius: 14, borderTopRightRadius: 14, maxHeight: '94%' },
  form: { padding: 20, gap: 14 },
  field: { gap: 6 },
  fieldLabel: { color: color.ink, fontWeight: '700' },
  error: { color: color.danger, fontWeight: '700' },
});
