/* TapDrums real-time sampler: freestanding C, compiled to WebAssembly and run on the audio thread.
 * No allocation, no locks and no branches on missing data while rendering. */
#include <wasm_simd128.h>

#define KITS 3
#define PIECES 12
#define VARIANTS 4
#define VOICES 64
#define MAX_BLOCK 4096
#define EXPORT(name) __attribute__((export_name(#name))) name

typedef struct { const float *data; int frames; } Sample;
typedef struct { Sample v[VARIANTS]; int count, cursor; } Bank;
typedef struct {
    const float *data;
    int frames, pos, choke_group, choking;
    float gain_l, gain_r, choke_env;
    unsigned age;
} Voice;

static Bank banks[KITS][PIECES];
static Voice voices[VOICES]; /* data == 0 means free */
static float out_l[MAX_BLOCK], out_r[MAX_BLOCK];
static float volume_target = 0.85f, volume = 0.85f, choke_step = 1.0f / 480.0f;
static unsigned next_age;
static int kit;

/* Constant-power gains (cos, sin of the pan angle) from the drummer's seat, hi-hat left and ride right:
 * kick 0, snare -.12, rim -.14, hats -.52, toms -.22 .18 .48, crashes -.65 .65, ride .55, bell .52 */
static const float PAN[PIECES][2] = {
    {.7071f, .7071f}, {.7705f, .6374f}, {.7804f, .6252f}, {.9298f, .3681f},
    {.9298f, .3681f}, {.8181f, .5750f}, {.6004f, .7997f}, {.3971f, .9178f},
    {.9625f, .2714f}, {.2714f, .9625f}, {.3461f, .9382f}, {.3681f, .9298f},
};
static const int CHOKE[PIECES] = {0, 0, 0, 1, 1}; /* closed and open hi-hat cut each other */

extern unsigned char __heap_base;
static unsigned heap;

/* Bump allocator, used only while loading samples. */
float *EXPORT(td_alloc)(int frames) {
    if (!heap) heap = ((unsigned)&__heap_base + 15u) & ~15u;
    unsigned p = heap;
    heap += ((unsigned)frames * 4u + 15u) & ~15u;
    unsigned have = (unsigned)__builtin_wasm_memory_size(0) << 16;
    if (heap > have && __builtin_wasm_memory_grow(0, (heap - have + 65535u) >> 16) == (__SIZE_TYPE__)-1) return 0;
    return (float *)p;
}

void EXPORT(td_add_sample)(int k, int piece, const float *data, int frames) {
    Bank *b = &banks[k][piece];
    if (b->count < VARIANTS) b->v[b->count++] = (Sample){data, frames};
}

void EXPORT(td_init)(float sample_rate) { choke_step = 1.0f / (0.010f * sample_rate); }
void EXPORT(td_set_kit)(int k) { kit = k; }
void EXPORT(td_set_volume)(float v) { volume_target = v; }
float *EXPORT(td_left)(void) { return out_l; }
float *EXPORT(td_right)(void) { return out_r; }

void EXPORT(td_trigger)(int piece, float velocity) {
    Bank *b = &banks[kit][piece];
    if (!b->count) return;
    const Sample *s = &b->v[b->cursor];
    b->cursor = (b->cursor + 1) % b->count; /* round robin */

    int slot = 0;
    for (int i = 0; i < VOICES; i++) {
        Voice *v = &voices[i];
        if (v->data && CHOKE[piece] && v->choke_group == CHOKE[piece]) v->choking = 1;
        /* First free voice, otherwise the oldest one. */
        if (voices[slot].data && (!v->data || v->age < voices[slot].age)) slot = i;
    }
    voices[slot] = (Voice){
        .data = s->data, .frames = s->frames, .choke_group = CHOKE[piece],
        .gain_l = velocity * PAN[piece][0], .gain_r = velocity * PAN[piece][1],
        .choke_env = 1.0f, .age = ++next_age,
    };
}

/* Transparent up to 0.88, then a smooth saturation that never exceeds 1. */
static inline float soft_limit(float x) {
    float a = x < 0 ? -x : x;
    if (a <= 0.88f) return x;
    float e = (a - 0.88f) / 0.12f;
    float y = e >= 3.0f ? 1.0f : e * (27.0f + e * e) / (27.0f + 9.0f * e * e); /* tanh approximation */
    y = 0.88f + 0.12f * y;
    return x < 0 ? -y : y;
}

/* Renders `n` frames into td_left/td_right and returns the peak. */
float EXPORT(td_render)(int n) {
    for (int f = 0; f < n; f++) out_l[f] = out_r[f] = 0.0f;

    for (int i = 0; i < VOICES; i++) {
        Voice *v = &voices[i];
        if (!v->data) continue;
        const float *src = v->data + v->pos;
        int left = v->frames - v->pos, count = left < n ? left : n, f = 0;

        if (v->choking) {
            for (; f < count && v->choke_env > 0.0f; f++, v->choke_env -= choke_step) {
                float s = src[f] * v->choke_env;
                out_l[f] += s * v->gain_l;
                out_r[f] += s * v->gain_r;
            }
            if (v->choke_env <= 0.0f) { v->data = 0; continue; }
        } else {
            v128_t gl = wasm_f32x4_splat(v->gain_l), gr = wasm_f32x4_splat(v->gain_r);
            for (; f + 4 <= count; f += 4) {
                v128_t s = wasm_v128_load(src + f);
                wasm_v128_store(out_l + f, wasm_f32x4_add(wasm_v128_load(out_l + f), wasm_f32x4_mul(s, gl)));
                wasm_v128_store(out_r + f, wasm_f32x4_add(wasm_v128_load(out_r + f), wasm_f32x4_mul(s, gr)));
            }
            for (; f < count; f++) {
                out_l[f] += src[f] * v->gain_l;
                out_r[f] += src[f] * v->gain_r;
            }
        }
        v->pos += count;
        if (v->pos >= v->frames) v->data = 0;
    }

    float peak = 0.0f;
    for (int f = 0; f < n; f++) {
        volume += (volume_target - volume) * 0.004f;
        float l = out_l[f] = soft_limit(out_l[f] * volume);
        float r = out_r[f] = soft_limit(out_r[f] * volume);
        if (l < 0) l = -l;
        if (r < 0) r = -r;
        if (l > peak) peak = l;
        if (r > peak) peak = r;
    }
    return peak;
}
