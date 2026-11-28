import React, { useState, useEffect, useRef } from 'react';
import { Plus, X, Info, RotateCcw, Camera, Loader2, Sparkles } from 'lucide-react';
import { RecipeCard } from '../components/RecipeCard';
import { Recipe, UserIngredient, RecipeRecommendation } from '../types';
import { api } from '../services/api';

interface HomeProps {
  recipes: Recipe[];
  onSelectRecipe: (recipe: Recipe) => void;
  onStartCooking?: (recipe: Recipe) => void;
  savedRecipeIds: string[];
  onToggleSave: (recipeId: string) => void;
  userIngredients: UserIngredient[];
  onUserIngredientsChange: (ingredients: UserIngredient[]) => void;
  pantryStaples: string[];
  onPantryStaplesChange: (staples: string[]) => void;
  equipment: string[];
  onEquipmentChange: (equipment: string[]) => void;
}

export const Home: React.FC<HomeProps> = ({
  onSelectRecipe,
  onStartCooking,
  savedRecipeIds,
  onToggleSave,
  userIngredients,
  onUserIngredientsChange,
  pantryStaples,
}) => {
  const [recommendations, setRecommendations] = useState<RecipeRecommendation[]>(() => {
    try {
      const cached = localStorage.getItem('samachify_cached_recs_v3');
      if (cached) return JSON.parse(cached);
    } catch {}
    return [];
  });
  const [isLoading, setIsLoading] = useState(false);
  const [isGeneratingMore, setIsGeneratingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string>('All');

  // Quick Add input state
  const [isAddingIngredient, setIsAddingIngredient] = useState(false);
  const [newIngredientName, setNewIngredientName] = useState('');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [photoMessage, setPhotoMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Fetch recommendations from backend
  const fetchRecipes = async () => {
    if (userIngredients.length === 0) {
      setRecommendations([]);
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);

    try {
      const response = await api.recommendRecipes({
        ingredients: userIngredients.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unit: i.unit,
          state: i.state,
        })),
        pantryStaples,
      });

      if (response && response.recommendations && response.recommendations.length > 0) {
        setRecommendations(response.recommendations);
        try {
          localStorage.setItem('samachify_cached_recs_v3', JSON.stringify(response.recommendations));
        } catch {}
      }
    } catch (err: any) {
      console.error('Error fetching recipes:', err);
      setErrorMsg(
        err?.message || 'Could not fetch recipes from server. Please verify backend is running.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchRecipes();
  }, [userIngredients, pantryStaples]);

  // Generate more AI recipes using Groq
  const handleGenerateMore = async () => {
    if (userIngredients.length === 0 || isGeneratingMore) return;
    setIsGeneratingMore(true);
    try {
      const response = await api.generateMoreRecipes({
        ingredients: userIngredients.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unit: i.unit,
          state: i.state,
        })),
        pantryStaples,
      });
      if (response && response.recommendations && response.recommendations.length > 0) {
        setRecommendations((prev) => {
          const existingIds = new Set(prev.map((r) => r.recipe.id));
          const newOnes = response.recommendations.filter((r) => !existingIds.has(r.recipe.id));
          return [...newOnes, ...prev];
        });
      }
    } catch (err: any) {
      console.warn('Could not generate more recipes:', err);
    } finally {
      setIsGeneratingMore(false);
    }
  };

  const CATEGORIES = ['All', 'Breakfast', 'Lunch', 'Dinner', 'Quick (< 25m)', 'Vegetarian'];

  const filteredRecommendations = recommendations.filter((rec) => {
    if (activeCategory === 'All') return true;
    if (activeCategory === 'Breakfast') return rec.recipe.mealType === 'Breakfast';
    if (activeCategory === 'Lunch') return rec.recipe.mealType === 'Lunch';
    if (activeCategory === 'Dinner') return rec.recipe.mealType === 'Dinner';
    if (activeCategory === 'Quick (< 25m)') {
      const totalTime = (rec.recipe.prepTimeMinutes || 10) + (rec.recipe.cookTimeMinutes || 10);
      return totalTime < 25;
    }
    if (activeCategory === 'Vegetarian') {
      return (rec.recipe.dietaryLabels || []).some((l) => l.toLowerCase().includes('veg'));
    }
    return true;
  });

  const displayedRecommendations =
    activeCategory === 'All'
      ? recommendations
      : filteredRecommendations;

  // Handle remove ingredient chip
  const handleRemoveChip = (indexToRemove: number) => {
    onUserIngredientsChange(userIngredients.filter((_, idx) => idx !== indexToRemove));
  };

  // Handle add ingredient (supports comma separated multiple items)
  const handleAddIngredient = (nameToAdd?: string) => {
    const raw = (nameToAdd || newIngredientName).trim();
    if (!raw) return;

    const parts = raw
      .split(',')
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    const newItems: UserIngredient[] = [];
    parts.forEach((part) => {
      if (!userIngredients.some((i) => i.name.toLowerCase() === part.toLowerCase())) {
        newItems.push({ name: part, state: 'raw' });
      }
    });

    if (newItems.length > 0) {
      onUserIngredientsChange([...userIngredients, ...newItems]);
    }

    setNewIngredientName('');
    setIsAddingIngredient(false);
  };

  // Handle camera / photo upload
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingPhoto(true);
    setPhotoMessage('Scanning photo for ingredients...');

    try {
      const detected = await api.identifyIngredientsFromImage(file);
      if (detected && detected.length > 0) {
        const toAdd = detected.filter(
          (name) => !userIngredients.some((u) => u.name.toLowerCase() === name.toLowerCase())
        );

        if (toAdd.length > 0) {
          onUserIngredientsChange([
            ...userIngredients,
            ...toAdd.map((name) => ({ name, state: 'raw' as const })),
          ]);
          setPhotoMessage(`Added: ${toAdd.join(', ')}`);
        } else {
          setPhotoMessage('All detected ingredients are already in your list.');
        }
      } else {
        setPhotoMessage('No new ingredients recognized. Try adding manually.');
      }
    } catch (err) {
      console.error('Error identifying photo:', err);
      setPhotoMessage('Could not analyze photo. Please try again.');
    } finally {
      setIsUploadingPhoto(false);
      setTimeout(() => setPhotoMessage(null), 3500);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Compute Missing Ingredients across top recommendations (NO PRICES)
  const getMissingIngredients = () => {
    const map = new Map<string, { name: string; icon: string }>();

    const getIconForIngredient = (name: string) => {
      const lower = name.toLowerCase();
      if (lower.includes('garlic')) return '🧄';
      if (lower.includes('ginger')) return '🫚';
      if (lower.includes('oil')) return '🫒';
      if (lower.includes('egg')) return '🥚';
      if (lower.includes('chilli') || lower.includes('pepper')) return '🌶️';
      if (lower.includes('coriander') || lower.includes('curry')) return '🌿';
      return '🌱';
    };

    recommendations.slice(0, 4).forEach((rec) => {
      const allMissing = [
        ...rec.missingRequiredIngredients,
        ...(rec.missingOptionalIngredients || []),
      ];

      allMissing.forEach((item) => {
        const isAlreadyHave = userIngredients.some(
          (u) => u.name.toLowerCase() === item.name.toLowerCase()
        );
        if (!isAlreadyHave && !map.has(item.name.toLowerCase())) {
          map.set(item.name.toLowerCase(), {
            name: item.name,
            icon: getIconForIngredient(item.name),
          });
        }
      });
    });

    const list = Array.from(map.values());
    if (list.length > 0) return list.slice(0, 3);

    // Fallback display matching standard items
    return [
      { name: 'Garlic', icon: '🧄' },
      { name: 'Ginger', icon: '🫚' },
      { name: 'Cooking Oil', icon: '🫒' },
    ];
  };

  const missingIngredientsList = getMissingIngredients();

  return (
    <div className="space-y-4 sm:space-y-5 pb-12">
      {/* 1. Header Section - Tightened Top Spacing */}
      <div className="pt-0">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0B3B24] tracking-tight font-sans">
          Recipe Suggestions
        </h1>
        <p className="text-xs sm:text-sm text-[#5D6F65] mt-0.5 font-medium">
          Here are some delicious recipes you can make with your ingredients.
        </p>
      </div>

      {/* Photo Recognition Banner Toast */}
      {photoMessage && (
        <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-600" />
            <span>{photoMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setPhotoMessage(null)}
            className="text-emerald-700 hover:text-black"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 2. Top Controls Row: Your Ingredients & Missing Ingredients */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        {/* Left: Your Ingredients Panel */}
        <div className="lg:col-span-8 bg-white rounded-3xl p-5 sm:p-6 border border-[#ECE7DE] shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm sm:text-base font-bold text-[#0B3B24]">
                Your Ingredients
              </h2>
              {isUploadingPhoto && (
                <div className="flex items-center gap-1.5 text-xs text-[#0B3B24] font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Analyzing image...</span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
              {userIngredients.map((ing, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#EDF2EE] text-[#1E3B2B] text-xs sm:text-sm font-semibold transition-all hover:bg-[#E2EBE4]"
                >
                  <span>{ing.name}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveChip(idx)}
                    className="p-0.5 rounded-full text-[#5A7365] hover:text-red-500 hover:bg-black/5 transition-colors"
                    aria-label={`Remove ${ing.name}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}

              {/* Inline Add Input */}
              {isAddingIngredient ? (
                <div className="inline-flex items-center gap-1.5 bg-[#F5EFE6] px-3 py-1 rounded-full border border-[#D5DDD7]">
                  <input
                    type="text"
                    autoFocus
                    value={newIngredientName}
                    onChange={(e) => setNewIngredientName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddIngredient();
                      } else if (e.key === 'Escape') {
                        setIsAddingIngredient(false);
                      }
                    }}
                    placeholder="e.g. Garlic, Eggs, Paneer..."
                    className="bg-transparent text-xs sm:text-sm text-[#11241A] placeholder-[#8A9C92] focus:outline-none w-36 sm:w-44"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddIngredient()}
                    className="text-xs font-bold text-[#0B3B24] hover:text-[#072818] px-1"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddingIngredient(false)}
                    className="text-[#8A9C92] hover:text-red-500"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAddingIngredient(true)}
                    className="w-8 h-8 rounded-full bg-white border border-[#D5DDD7] shadow-2xs flex items-center justify-center text-[#1E3B2B] hover:bg-[#EDF2EE] hover:scale-105 transition-all"
                    title="Add ingredient manually"
                    aria-label="Add ingredient manually"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                  </button>

                  {/* Camera / Photo Upload Button */}
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handlePhotoUpload}
                    accept="image/*"
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploadingPhoto}
                    className="w-8 h-8 rounded-full bg-white border border-[#D5DDD7] shadow-2xs flex items-center justify-center text-[#1E3B2B] hover:bg-[#EDF2EE] hover:scale-105 transition-all disabled:opacity-50"
                    title="Upload photo of ingredients"
                    aria-label="Upload photo of ingredients"
                  >
                    <Camera className="w-4 h-4 stroke-[2.2]" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Missing Ingredients Panel (Strictly No Prices) */}
        <div className="lg:col-span-4 bg-white rounded-3xl p-5 sm:p-6 border border-[#ECE7DE] shadow-xs flex flex-col justify-between">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-[#0B3B24] mb-3">
              Missing Ingredients
            </h2>

            <div className="space-y-2.5">
              {missingIngredientsList.map((item, idx) => (
                <div key={idx} className="flex items-center justify-between text-xs sm:text-sm">
                  <div className="flex items-center gap-2.5 text-[#2C3E35] font-medium">
                    <span className="text-base shrink-0">{item.icon}</span>
                    <span>{item.name}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="text-[11px] text-[#7A8C82] flex items-center gap-1.5 mt-3.5 pt-3 border-t border-[#F0ECE4]">
            <Info className="w-3.5 h-3.5 shrink-0 text-[#7A8C82]" />
            <span>(Optional but recommended)</span>
          </div>
        </div>
      </div>

      {/* 3. Category Filter Pills & Generate More AI Button */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-1">
        {/* Category Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 sm:pb-0 scrollbar-none">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all shrink-0 ${
                activeCategory === cat
                  ? 'bg-[#0B3B24] text-white shadow-xs'
                  : 'bg-white text-[#5D6F65] border border-[#ECE7DE] hover:bg-[#F5EFE6]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Generate More AI Suggestions Button */}
        <button
          type="button"
          onClick={handleGenerateMore}
          disabled={isGeneratingMore || isLoading}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#E67E22] hover:bg-[#D35400] active:scale-95 text-white text-xs font-bold shadow-xs transition-all disabled:opacity-60 shrink-0"
        >
          {isGeneratingMore ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Generating AI Recipes...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              <span>Generate More Recipes</span>
            </>
          )}
        </button>
      </div>

      {/* 4. Error Banner */}
      {errorMsg && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm flex items-center justify-between">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={fetchRecipes}
            className="flex items-center gap-1 px-3 py-1 bg-red-600 text-white rounded-lg text-xs font-bold hover:bg-red-700"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* 5. Recipe Cards Grid */}
      <div>
        {isLoading && recommendations.length === 0 ? (
          /* Loading Skeletons */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="bg-white rounded-3xl overflow-hidden border border-[#ECE7DE] animate-pulse"
              >
                <div className="h-48 bg-[#EDE8DE]" />
                <div className="p-5 space-y-3">
                  <div className="h-5 bg-[#EDE8DE] rounded-md w-3/4" />
                  <div className="h-3.5 bg-[#EDE8DE] rounded-md w-1/2" />
                  <div className="h-6 bg-[#EDE8DE] rounded-full w-2/3" />
                  <div className="h-3 bg-[#EDE8DE] rounded-md w-full" />
                  <div className="h-10 bg-[#EDE8DE] rounded-xl w-full mt-4" />
                </div>
              </div>
            ))}
          </div>
        ) : displayedRecommendations.length === 0 ? (
          /* Empty State */
          <div className="text-center py-14 bg-white rounded-3xl border border-[#ECE7DE] p-8">
            <p className="text-sm text-[#5D6F65]">
              No recipes found for this filter. Try selecting "All" or adding more ingredients.
            </p>
          </div>
        ) : (
          /* 4 Recipe Cards in Responsive Grid */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 xl:gap-6">
            {displayedRecommendations.slice(0, 4).map((rec, index) => (
              <RecipeCard
                key={rec.recipe.id || index}
                recipe={rec.recipe}
                matchPercentage={rec.matchPercentage}
                matchedIngredients={rec.matchedIngredients}
                missingIngredients={rec.missingRequiredIngredients}
                canCookWithoutShopping={rec.canCookWithoutBuyingAnything}
                isSaved={savedRecipeIds.includes(rec.recipe.id)}
                onToggleSave={onToggleSave}
                onSelectRecipe={onSelectRecipe}
                onStartCooking={onStartCooking}
                isBestMatch={index === 0}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
