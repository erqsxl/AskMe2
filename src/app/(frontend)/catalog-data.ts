export type StoreLocation = {
  id: string; chainId: 'magnum' | 'small'; name: string;
  address: string; lat: number; lng: number;
  color: string; hours: string; phone: string;
};
export type AisleDef = { id: string; label: string; x: number; y: number; w: number; h: number; color: string };
export type ProductAvail = { chainId: string; aisle: string };
export type BranchOffer = { branchId: number; name: string; address: string; price: number; inStock: 0 | 1 };
export type Product = { id: string; name: string; price: number; image: string; description: string; category: string; storeAvailability: ProductAvail[]; offers?: BranchOffer[] };

// ─── 5 MAGNUM + 5 SMALL: адреса и координаты Алматы ──────────────────────────
export const STORES: StoreLocation[] = [
  { id: 'magnum-1', chainId: 'magnum', name: 'Magnum', address: 'пр. Розыбакиева, 247А', lat: 43.2658, lng: 76.9285, color: '#dc2626', hours: '08:00–23:00', phone: '+7 727 355-00-00' },
  { id: 'magnum-2', chainId: 'magnum', name: 'Magnum', address: 'пр. Аль-Фараби, 17',    lat: 43.2231, lng: 76.9183, color: '#dc2626', hours: '08:00–23:00', phone: '+7 727 355-00-01' },
  { id: 'magnum-3', chainId: 'magnum', name: 'Magnum', address: 'ул. Тимирязева, 42',    lat: 43.2756, lng: 76.8924, color: '#dc2626', hours: '08:00–23:00', phone: '+7 727 355-00-02' },
  { id: 'magnum-4', chainId: 'magnum', name: 'Magnum', address: 'пр. Сейфуллина, 502',   lat: 43.2867, lng: 76.9312, color: '#dc2626', hours: '08:00–23:00', phone: '+7 727 355-00-03' },
  { id: 'magnum-5', chainId: 'magnum', name: 'Magnum', address: 'мкр. Самал-2, 111',      lat: 43.2398, lng: 76.9023, color: '#dc2626', hours: '08:00–23:00', phone: '+7 727 355-00-04' },
  { id: 'small-1',  chainId: 'small',  name: 'Small',  address: 'пр. Абая, 150',          lat: 43.2506, lng: 76.9086, color: '#2563eb', hours: '09:00–22:00', phone: '+7 727 273-00-00' },
  { id: 'small-2',  chainId: 'small',  name: 'Small',  address: 'ул. Байзакова, 280',     lat: 43.2634, lng: 76.9138, color: '#2563eb', hours: '09:00–22:00', phone: '+7 727 273-00-01' },
  { id: 'small-3',  chainId: 'small',  name: 'Small',  address: 'пр. Рыскулова, 103',     lat: 43.2789, lng: 76.8756, color: '#2563eb', hours: '09:00–22:00', phone: '+7 727 273-00-02' },
  { id: 'small-4',  chainId: 'small',  name: 'Small',  address: 'пр. Раимбека, 212',      lat: 43.2234, lng: 76.9345, color: '#2563eb', hours: '09:00–22:00', phone: '+7 727 273-00-03' },
  { id: 'small-5',  chainId: 'small',  name: 'Small',  address: 'ул. Гагарина, 135',      lat: 43.2512, lng: 76.9234, color: '#2563eb', hours: '09:00–22:00', phone: '+7 727 273-00-04' },
];

export const CHAIN_META = {
  magnum: { label: 'Magnum Cash&Carry', color: '#dc2626', textColor: 'white' },
  small:  { label: 'Small',             color: '#2563eb', textColor: 'white' },
};

export const CATEGORIES = [
  { id: 'dairy',     label: 'Молочные',       icon: '🥛', bg: '#dcfce7' },
  { id: 'produce',   label: 'Овощи и фрукты', icon: '🥬', bg: '#fef9c3' },
  { id: 'meat',      label: 'Мясо и рыба',    icon: '🥩', bg: '#fee2e2' },
  { id: 'bakery',    label: 'Хлебобулочные',  icon: '🍞', bg: '#fef3c7' },
  { id: 'dry',       label: 'Бакалея',        icon: '🌾', bg: '#dbeafe' },
  { id: 'beverages', label: 'Напитки',        icon: '🧃', bg: '#e0f2fe' },
  { id: 'household', label: 'Хозтовары',      icon: '🧹', bg: '#f3e8ff' },
  { id: 'cleaning',  label: 'Бытхимия',       icon: '🧴', bg: '#fce7f3' },
];

// ─── Схемы залов (отдельно для каждой сети) ──────────────────────────────────
export const STORE_AISLES: Record<string, AisleDef[]> = {
  magnum: [
    { id: 'A', label: 'A — Молочные продукты', x: 20,  y: 22,  w: 85,  h: 150, color: '#dcfce7' },
    { id: 'B', label: 'B — Хлеб и выпечка',   x: 120, y: 22,  w: 85,  h: 150, color: '#fef3c7' },
    { id: 'C', label: 'C — Овощи и фрукты',   x: 220, y: 22,  w: 85,  h: 150, color: '#fef9c3' },
    { id: 'D', label: 'D — Мясо и рыба',      x: 320, y: 22,  w: 85,  h: 150, color: '#fee2e2' },
    { id: 'E', label: 'E — Бакалея',          x: 420, y: 22,  w: 95,  h: 150, color: '#dbeafe' },
    { id: 'F', label: 'F — Хозтовары',        x: 20,  y: 190, w: 150, h: 68,  color: '#f3e8ff' },
    { id: 'G', label: 'G — Напитки',          x: 185, y: 190, w: 150, h: 68,  color: '#e0f2fe' },
    { id: 'H', label: 'H — Бытхимия',         x: 350, y: 190, w: 165, h: 68,  color: '#fce7f3' },
  ],
  small: [
    { id: 'A', label: 'A — Молочные/Яйца',    x: 20,  y: 22,  w: 155, h: 140, color: '#dcfce7' },
    { id: 'B', label: 'B — Хлеб/Бакалея',    x: 190, y: 22,  w: 155, h: 140, color: '#fef9c3' },
    { id: 'C', label: 'C — Овощи/Мясо',      x: 360, y: 22,  w: 155, h: 140, color: '#fee2e2' },
    { id: 'D', label: 'D — Напитки',          x: 20,  y: 178, w: 230, h: 62,  color: '#e0f2fe' },
    { id: 'E', label: 'E — Хозтовары/Химия',  x: 265, y: 178, w: 250, h: 62,  color: '#f3e8ff' },
  ],
};

export const PRODUCTS: Product[] = [
  { id: '1',  name: 'Молоко "Белое золото" 2,5%',   price: 390,  image: 'https://images.unsplash.com/photo-1634141510639-d691d86f47be?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&h=300&w=400&q=80',  description: 'Пастеризованное молоко высшего качества, 1 литр.',            category: 'dairy',     storeAvailability: [{ chainId: 'magnum', aisle: 'A1' }, { chainId: 'small', aisle: 'A1' }] },
  { id: '2',  name: 'Хлеб белый нарезной',           price: 180,  image: 'https://images.unsplash.com/photo-1598373182133-52452f7691ef?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&h=300&w=400&q=80',  description: 'Свежий белый хлеб, 500г. Выпечка ежедневно.',                 category: 'bakery',    storeAvailability: [{ chainId: 'magnum', aisle: 'B1' }, { chainId: 'small', aisle: 'B1' }] },
  { id: '3',  name: 'Яйца куриные С1, 10 шт',        price: 520,  image: 'https://images.unsplash.com/photo-1506976785307-8732e854ad03?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&h=300&w=400&q=80',  description: 'Свежие куриные яйца первой категории.',                       category: 'dairy',     storeAvailability: [{ chainId: 'magnum', aisle: 'A2' }, { chainId: 'small', aisle: 'A2' }] },
  { id: '4',  name: 'Бананы, за 1 кг',               price: 750,  image: 'https://images.unsplash.com/photo-1587334206596-c0f9f7dccbe6?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&h=300&w=400&q=80',  description: 'Спелые сладкие бананы из Эквадора.',                          category: 'produce',   storeAvailability: [{ chainId: 'magnum', aisle: 'C1' }, { chainId: 'small', aisle: 'B2' }] },
  { id: '5',  name: 'Яблоки Голден, за 1 кг',        price: 680,  image: 'https://images.unsplash.com/photo-1784043436247-d19d1180612d?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&h=300&w=400&q=80',  description: 'Сладкие яблоки сорта Голден.',                                category: 'produce',   storeAvailability: [{ chainId: 'magnum', aisle: 'C2' }, { chainId: 'small', aisle: 'C1' }] },
  { id: '6',  name: 'Куриная грудка охл., 1 кг',     price: 1450, image: 'https://images.unsplash.com/photo-1604503468506-a8da13d82791?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&h=300&w=400&q=80',  description: 'Охлаждённое куриное филе, цена за кг.',                       category: 'meat',      storeAvailability: [{ chainId: 'magnum', aisle: 'D1' }, { chainId: 'small', aisle: 'C2' }] },
  { id: '7',  name: 'Макароны Barilla Spaghetti',    price: 680,  image: 'https://images.unsplash.com/photo-1551462147-ff29053bfc14?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&h=300&w=400&q=80',  description: 'Итальянские спагетти из твёрдых сортов пшеницы, 500г.',      category: 'dry',       storeAvailability: [{ chainId: 'magnum', aisle: 'E1' }, { chainId: 'small', aisle: 'B3' }] },
  { id: '8',  name: 'Масло подсолнечное, 1 л',       price: 890,  image: 'https://images.unsplash.com/photo-1552592074-ea7a91b851b3?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&h=300&w=400&q=80',  description: 'Рафинированное дезодорированное масло.',                      category: 'dry',       storeAvailability: [{ chainId: 'magnum', aisle: 'E2' }, { chainId: 'small', aisle: 'B4' }] },
  { id: '9',  name: 'Порошок Ariel 3 кг',            price: 2890, image: 'https://images.unsplash.com/photo-1649005011845-ef225c89da86?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&h=300&w=400&q=80',  description: 'Стиральный порошок для белого и цветного белья.',             category: 'household', storeAvailability: [{ chainId: 'magnum', aisle: 'F1' }, { chainId: 'small', aisle: 'E1' }] },
  { id: '10', name: 'Fairy для посуды, 500 мл',      price: 590,  image: 'https://images.unsplash.com/photo-1590610994353-7b0e7546e681?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&h=300&w=400&q=80',  description: 'Концентрированное средство для мытья посуды.',                category: 'cleaning',  storeAvailability: [{ chainId: 'magnum', aisle: 'H1' }, { chainId: 'small', aisle: 'E2' }] },
  { id: '11', name: 'Йогурт Danone клубника, 125г',  price: 220,  image: 'https://images.unsplash.com/photo-1717231363294-439c1544bd8d?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&h=300&w=400&q=80',  description: 'Питьевой йогурт с клубничным наполнителем.',                 category: 'dairy',     storeAvailability: [{ chainId: 'magnum', aisle: 'A3' }, { chainId: 'small', aisle: 'A3' }] },
  { id: '12', name: 'Рис длиннозёрный, 1 кг',        price: 450,  image: 'https://images.unsplash.com/photo-1536304993881-ff6e9eefa2a6?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&h=300&w=400&q=80',  description: 'Шлифованный длиннозёрный рис высшего качества.',             category: 'dry',       storeAvailability: [{ chainId: 'magnum', aisle: 'E3' }] },
  { id: '13', name: 'Сок Rich апельсиновый, 1 л',    price: 820,  image: 'https://images.unsplash.com/photo-1577680716097-9a565ddc2007?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&h=300&w=400&q=80',  description: 'Апельсиновый сок без консервантов.',                         category: 'beverages', storeAvailability: [{ chainId: 'magnum', aisle: 'G1' }, { chainId: 'small', aisle: 'D1' }] },
  { id: '14', name: 'Помидоры свежие, 1 кг',         price: 520,  image: 'https://images.unsplash.com/photo-1582284540020-8acbe03f4924?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&h=300&w=400&q=80',  description: 'Свежие спелые томаты, цена за кг.',                          category: 'produce',   storeAvailability: [{ chainId: 'magnum', aisle: 'C3' }, { chainId: 'small', aisle: 'C3' }] },
];
