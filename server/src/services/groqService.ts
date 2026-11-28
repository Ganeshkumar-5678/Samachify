import { Groq } from 'groq-sdk';
import dotenv from 'dotenv';
import path from 'path';
import { Recipe, UserIngredient, VisualType } from '../types/index.js';
import { CURATED_RECIPES } from '../data/curatedRecipes.js';
import { getVerifiedDishImage } from './imageService.js';

export const SUPPORTED_GROQ_MODELS = [
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'mixtral-8x7b-32768',
  'gemma2-9b-it',
] as const;

export function getVerifiedGroqModel(): string {
  const configured = process.env.GROQ_MODEL?.trim();
  if (configured && (SUPPORTED_GROQ_MODELS as readonly string[]).includes(configured)) {
    return configured;
  }
  return 'qwen/qwen3.8-27b';
}

let currentApiKey: string | null = null;
let groqClient: Groq | null = null;

export function getGroqClient(): Groq | null {
  // Dynamically check if .env on disk has been updated
  const keyCandidate = process.env.GROQ_API_KEY?.trim();
  if (
    !keyCandidate ||
    keyCandidate === 'PASTE_YOUR_KEY_HERE' ||
    keyCandidate === 'your_groq_api_key_here' ||
    keyCandidate === 'YOUR_GROQ_API_KEY'
  ) {
    dotenv.config();
    dotenv.config({ path: path.resolve(process.cwd(), '.env'), override: true });
    dotenv.config({ path: path.resolve(process.cwd(), '../.env'), override: true });
  }

  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (
    !apiKey ||
    apiKey === '' ||
    apiKey === 'PASTE_YOUR_KEY_HERE' ||
    apiKey === 'your_groq_api_key_here' ||
    apiKey === 'YOUR_GROQ_API_KEY'
  ) {
    groqClient = null;
    currentApiKey = null;
    return null;
  }

  if (!groqClient || currentApiKey !== apiKey) {
    currentApiKey = apiKey;
    groqClient = new Groq({ apiKey });
  }
  return groqClient;
}

export function isGroqConfigured(): boolean {
  return getGroqClient() !== null;
}

const VALID_VISUAL_TYPES: VisualType[] = [
  'chop',
  'heat_oil',
  'temper_spices',
  'saute',
  'add_ingredients',
  'boil',
  'simmer',
  'steam',
  'blend',
  'garnish',
  'serve',
];

/**
 * Generate a tailored recipe using Groq Llama 3.3 model based strictly on user ingredients.
 */
export async function generateRecipeWithGroq(
  userIngredients: UserIngredient[],
  pantryStaples: string[] = [],
  equipment: string[] = [],
  preferences?: {
    dietary?: string[];
    cuisine?: string[];
    mealType?: string[];
  }
): Promise<Recipe | null> {
  const client = getGroqClient();
  if (!client) {
    console.info('[GroqService] Groq API key is not configured. Falling back transparently to curated recipe library.');
    return null;
  }

  const model = getVerifiedGroqModel();

  const ingredientListStr = userIngredients
    .map(
      (ing) =>
        `- ${ing.name}${ing.quantity ? ` (${ing.quantity} ${ing.unit || ''})` : ''}${
          ing.state ? ` [State: ${ing.state}]` : ''
        }`
    )
    .join('\n');

  const staplesStr = pantryStaples.length > 0 ? pantryStaples.join(', ') : 'Basic salt and water only';
  const equipmentStr = equipment.length > 0 ? equipment.join(', ') : 'Standard kitchen cookware';
  const dietaryStr = preferences?.dietary?.length ? preferences.dietary.join(', ') : 'Any';
  const cuisineStr = preferences?.cuisine?.length ? preferences.cuisine.join(', ') : 'Tamil Nadu or Indian preferred';

  const systemPrompt = `You are SAMACHIFY's Chef AI, an expert culinary assistant specializing in Tamil Nadu home cooking, South Indian cuisine, and international cooking.
Your role is to create delicious, practical, authentic recipes that maximize the user's available ingredients while minimizing or eliminating missing ingredients.

STRICT RULES:
1. The dish MUST primarily be built from the user's provided ingredients.
2. DO NOT introduce major unlisted ingredients such as eggs, chicken, meat, fish, paneer, pasta, noodles, or bread unless explicitly provided.
3. If the user provides Rice, Onion, Tomato, Potato, Chili Powder: suggest dishes like Tomato Potato Rice, Spicy Potato Rice, South Indian Tomato Rice, or One-Pot Masala Rice.
4. Keep the recipe concise with 3 to 5 numbered cooking steps.
5. Every step MUST include:
   - "visualType" strictly chosen from: ${VALID_VISUAL_TYPES.join(', ')}
   - "instruction" clearly explaining the action
   - "timerSeconds" (number of seconds to count down, or 0 if instantaneous)
   - "donenessCue" (sensory cue like "until onions turn translucent golden brown" or "mustard seeds crackle")
   - "heatLevel" ('low' | 'medium' | 'high' | 'off')
6. Return ONLY valid JSON matching the exact schema requested. No markdown formatting, no code fences, no conversational prose.`;

  const userPrompt = `The user has these available ingredients:
${ingredientListStr}

Declared pantry staples:
${staplesStr}

Available equipment:
${equipmentStr}

Preferences:
Dietary: ${dietaryStr}
Cuisine: ${cuisineStr}

Generate a complete, delicious recipe that strictly utilizes these ingredients. Return ONLY the JSON object conforming to this TypeScript shape:
{
  "id": "ai-recipe-" + Date.now(),
  "title": string,
  "description": string,
  "cuisine": string,
  "region": string,
  "mealType": "Breakfast" | "Lunch" | "Dinner" | "Snacks" | "Desserts",
  "provenance": "ai_generated",
  "prepTimeMinutes": number,
  "cookTimeMinutes": number,
  "difficulty": "Easy" | "Medium" | "Hard",
  "servings": number,
  "equipment": string[],
  "ingredients": [
    {
      "name": string,
      "quantity": number,
      "unit": string,
      "isOptional": boolean,
      "substitutions": string[],
      "notes": string
    }
  ],
  "steps": [
    {
      "stepNumber": number,
      "instruction": string,
      "visualType": "chop" | "heat_oil" | "temper_spices" | "saute" | "add_ingredients" | "boil" | "simmer" | "steam" | "blend" | "garnish" | "serve",
      "ingredients": [{"name": string, "quantity": number, "unit": string}],
      "equipment": string[],
      "heatLevel": "low" | "medium" | "high" | "off",
      "durationMinutes": number,
      "timerSeconds": number,
      "donenessCue": string
    }
  ],
  "dietaryLabels": string[],
  "allergenInfo": string[],
  "safetyAdvice": string,
  "storageAdvice": string,
  "imageUrl": string,
  "tips": string[],
  "estimatedCostInr": number
}`;

  try {
    let completion;
    try {
      completion = await client.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.3,
        max_tokens: 950,
        response_format: { type: 'json_object' },
      });
    } catch (modelErr: any) {
      if (modelErr?.status === 404 || modelErr?.message?.includes('model_not_found') || modelErr?.message?.includes('does not exist')) {
        console.warn(`[GroqService] Model ${model} not available in this Groq account. Retrying with qwen/qwen3.8-27b...`);
        completion = await client.chat.completions.create({
          model: 'qwen/qwen3.8-27b',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.3,
          max_tokens: 950,
          response_format: { type: 'json_object' },
        });
      } else {
        throw modelErr;
      }
    }

    const content = completion.choices[0]?.message?.content;
    if (!content) {
      console.warn('[GroqService] Received empty content from Groq');
      return null;
    }

    const parsed = JSON.parse(content) as Recipe;
    parsed.id = parsed.id || `groq-${Date.now()}`;
    parsed.provenance = 'ai_generated';
    parsed.prepTimeMinutes = Number(parsed.prepTimeMinutes) || 15;
    parsed.cookTimeMinutes = Number(parsed.cookTimeMinutes) || 20;
    parsed.servings = Number(parsed.servings) || 2;
    parsed.difficulty = (['Easy', 'Medium', 'Hard'].includes(parsed.difficulty) ? parsed.difficulty : 'Medium') as 'Easy' | 'Medium' | 'Hard';
    parsed.dietaryLabels = Array.isArray(parsed.dietaryLabels) ? parsed.dietaryLabels : ['Vegetarian'];
    parsed.allergenInfo = Array.isArray(parsed.allergenInfo) ? parsed.allergenInfo : [];
    parsed.tips = Array.isArray(parsed.tips) ? parsed.tips : [];
    parsed.equipment = Array.isArray(parsed.equipment) ? parsed.equipment : [];

    // Normalize ingredients
    parsed.ingredients = (parsed.ingredients || []).map((ing: any) => {
      const name = typeof ing === 'string' ? ing : (ing.name || ing.ingredient || ing.item || 'Ingredient');
      return {
        name: name.trim(),
        quantity: Number(ing.quantity) || 1,
        unit: ing.unit || '',
        isOptional: Boolean(ing.isOptional),
        substitutions: Array.isArray(ing.substitutions) ? ing.substitutions : [],
        notes: ing.notes || '',
      };
    });

    // Normalize steps
    parsed.steps = (parsed.steps || []).map((step, idx) => ({
      ...step,
      stepNumber: idx + 1,
      instruction: step.instruction || '',
      visualType: VALID_VISUAL_TYPES.includes(step.visualType) ? step.visualType : 'saute',
      heatLevel: (['low', 'medium', 'high', 'off'].includes(step.heatLevel || '') ? step.heatLevel : 'medium') as any,
      timerSeconds: typeof step.timerSeconds === 'number' ? step.timerSeconds : (Number(step.durationMinutes) || 2) * 60,
      donenessCue: step.donenessCue || '',
      ingredients: Array.isArray(step.ingredients) ? step.ingredients : [],
      equipment: Array.isArray(step.equipment) ? step.equipment : [],
    }));

    parsed.instructions = parsed.steps.map((s) => s.instruction);

    // Guaranteed accurate dish-matching image
    parsed.imageUrl = getVerifiedDishImage(parsed.title, parsed.ingredients, parsed.description);

    return parsed;
  } catch (error: any) {
    console.error('[GroqService] Error invoking Groq API:', error?.message || error);
    return null;
  }
}

/**
 * Generate multiple tailored recipes at once (e.g. for "Generate More Recipes" button or initial recommendations)
 */
export async function generateMultipleRecipesWithGroq(
  userIngredients: UserIngredient[],
  pantryStaples: string[] = [],
  equipment: string[] = [],
  preferences?: {
    dietary?: string[];
    cuisine?: string[];
    mealType?: string[];
  },
  count: number = 3
): Promise<Recipe[]> {
  const client = getGroqClient();
  if (!client) {
    return [];
  }

  const model = getVerifiedGroqModel();
  const ingredientListStr = userIngredients
    .map((ing) => `- ${ing.name}${ing.quantity ? ` (${ing.quantity} ${ing.unit || ''})` : ''}`)
    .join('\n');

  const staplesStr = pantryStaples.length > 0 ? pantryStaples.join(', ') : 'Basic salt, oil, water';
  const dietaryStr = preferences?.dietary?.length ? preferences.dietary.join(', ') : 'Any';
  const cuisineStr = preferences?.cuisine?.length ? preferences.cuisine.join(', ') : 'Indian / Home-cooking';

  const systemPrompt = `You are SAMACHIFY's Chef AI. Return valid JSON only with key "recipes": array of ${count} distinct recipes.
STRICT RULES:
1. Recipes MUST be built from the user's available ingredients.
2. DO NOT introduce unlisted core ingredients like eggs, meat, fish, paneer, pasta, noodles, or bread unless provided by the user.
3. Suggest different styles (e.g. one-pot rice, dry stir-fry/roast, spiced gravy, tiffin).
4. Keep step instructions clear and concise (3 to 4 steps per recipe).
5. For each recipe provide: id, title, description, cuisine, region, mealType, prepTimeMinutes, cookTimeMinutes, difficulty ('Easy' | 'Medium' | 'Hard'), servings, ingredients, steps (stepNumber, instruction, visualType, timerSeconds, heatLevel), tips, dietaryLabels.`;

  const userPrompt = `User available ingredients:
${ingredientListStr}

Declared pantry staples:
${staplesStr}

Preferences:
Dietary: ${dietaryStr}
Cuisine: ${cuisineStr}

Return JSON with "recipes": [ ... ${count} distinct recipes ... ]`;

  try {
    let completion;
    try {
      completion = await client.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.3,
        max_tokens: 1200,
        response_format: { type: 'json_object' },
      });
    } catch (modelErr: any) {
      if (modelErr?.status === 404 || modelErr?.message?.includes('model_not_found') || modelErr?.message?.includes('does not exist')) {
        completion = await client.chat.completions.create({
          model: 'qwen/qwen3.8-27b',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.3,
          max_tokens: 1200,
          response_format: { type: 'json_object' },
        });
      } else {
        throw modelErr;
      }
    }

    const content = completion.choices[0]?.message?.content;
    if (!content) return [];

    const parsed = JSON.parse(content);
    const rawRecipes: any[] = Array.isArray(parsed.recipes) ? parsed.recipes : [];

    const normalizedRecipes: Recipe[] = rawRecipes.map((r, idx) => {
      const rec: Recipe = {
        id: r.id || `groq-batch-${Date.now()}-${idx}`,
        title: r.title || 'Chef Special',
        description: r.description || 'Delicious dish made with your ingredients.',
        cuisine: r.cuisine || 'South Indian',
        region: r.region || 'Home-style',
        mealType: (['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Desserts'].includes(r.mealType) ? r.mealType : 'Lunch') as any,
        provenance: 'ai_generated',
        prepTimeMinutes: Number(r.prepTimeMinutes) || 10,
        cookTimeMinutes: Number(r.cookTimeMinutes) || 15,
        difficulty: (['Easy', 'Medium', 'Hard'].includes(r.difficulty) ? r.difficulty : 'Easy') as any,
        servings: Number(r.servings) || 2,
        equipment: Array.isArray(r.equipment) ? r.equipment : ['Pan', 'Spatula'],
        ingredients: (r.ingredients || []).map((i: any) => {
          const name = typeof i === 'string' ? i : (i.name || i.ingredient || i.item || 'Ingredient');
          return {
            name: name.trim(),
            quantity: Number(i.quantity) || 1,
            unit: i.unit || '',
            isOptional: Boolean(i.isOptional),
            substitutions: Array.isArray(i.substitutions) ? i.substitutions : [],
            notes: i.notes || '',
          };
        }),
        steps: (r.steps || []).map((s: any, sIdx: number) => ({
          stepNumber: sIdx + 1,
          instruction: s.instruction || '',
          visualType: VALID_VISUAL_TYPES.includes(s.visualType) ? s.visualType : 'saute',
          heatLevel: (['low', 'medium', 'high', 'off'].includes(s.heatLevel) ? s.heatLevel : 'medium') as any,
          durationMinutes: Number(s.durationMinutes) || 3,
          timerSeconds: typeof s.timerSeconds === 'number' ? s.timerSeconds : (Number(s.durationMinutes) || 2) * 60,
          donenessCue: s.donenessCue || '',
          ingredients: Array.isArray(s.ingredients) ? s.ingredients : [],
          equipment: Array.isArray(s.equipment) ? s.equipment : [],
        })),
        instructions: (r.steps || []).map((s: any) => s.instruction || ''),
        dietaryLabels: Array.isArray(r.dietaryLabels) ? r.dietaryLabels : ['Vegetarian'],
        allergenInfo: Array.isArray(r.allergenInfo) ? r.allergenInfo : [],
        safetyAdvice: r.safetyAdvice || 'Serve fresh and hot.',
        storageAdvice: r.storageAdvice || 'Refrigerate in an airtight container for up to 2 days.',
        imageUrl: '',
        tips: Array.isArray(r.tips) ? r.tips : [],
        estimatedCostInr: 0,
      };

      // Accurate verified image matching
      rec.imageUrl = getVerifiedDishImage(rec.title, rec.ingredients, rec.description);
      return rec;
    });

    return normalizedRecipes;
  } catch (err: any) {
    console.error('[GroqService] Error in generateMultipleRecipesWithGroq:', err?.message || err);
    return [];
  }
}
