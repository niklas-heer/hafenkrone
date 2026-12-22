//! Texture atlas mip generation, depth/MSAA targets, and shared bind-group helpers.
use super::*;

fn srgb_to_linear_u8(v: u8) -> f32 {
    let s = f32::from(v) / 255.0;
    if s <= 0.04045 {
        s / 12.92
    } else {
        ((s + 0.055) / 1.055).powf(2.4)
    }
}

fn linear_to_srgb_u8(l: f32) -> u8 {
    let c = l.clamp(0.0, 1.0);
    let s = if c <= 0.0031308 {
        12.92 * c
    } else {
        1.055 * c.powf(1.0 / 2.4) - 0.055
    };
    (s * 255.0 + 0.5).clamp(0.0, 255.0) as u8
}

struct SrgbLuts {
    to_linear: [f32; 256],
    to_srgb: [u8; 4096],
}

impl SrgbLuts {
    fn new() -> Self {
        let mut to_linear = [0.0f32; 256];
        for (i, slot) in to_linear.iter_mut().enumerate() {
            *slot = srgb_to_linear_u8(i as u8);
        }
        let mut to_srgb = [0u8; 4096];
        for (i, slot) in to_srgb.iter_mut().enumerate() {
            *slot = linear_to_srgb_u8(i as f32 / 4095.0);
        }
        Self { to_linear, to_srgb }
    }
}

/// 2x2 sRGB-aware mip downsample for RGBA8 sRGB textures (preserves brightness & alpha).
fn downsample_mip_srgb(src: &[u8], src_size: u32, luts: &SrgbLuts) -> Vec<u8> {
    let dst_size = (src_size / 2).max(1);
    let mut dst = vec![0u8; (dst_size * dst_size * 4) as usize];
    let stride = (src_size * 4) as usize;
    for y in 0..dst_size {
        let sy = (y * 2) as usize;
        for x in 0..dst_size {
            let sx = (x * 2) as usize;
            let o00 = sy * stride + sx * 4;
            let o10 = o00 + 4;
            let o01 = (sy + 1) * stride + sx * 4;
            let o11 = o01 + 4;
            let out = ((y * dst_size + x) * 4) as usize;
            for ch in 0..3 {
                let lin = 0.25
                    * (luts.to_linear[src[o00 + ch] as usize]
                        + luts.to_linear[src[o10 + ch] as usize]
                        + luts.to_linear[src[o01 + ch] as usize]
                        + luts.to_linear[src[o11 + ch] as usize]);
                let idx = ((lin * 4095.0 + 0.5) as usize).min(4095);
                dst[out + ch] = luts.to_srgb[idx];
            }
            let a = (u16::from(src[o00 + 3])
                + u16::from(src[o10 + 3])
                + u16::from(src[o01 + 3])
                + u16::from(src[o11 + 3])
                + 2)
                / 4;
            dst[out + 3] = a as u8;
        }
    }
    dst
}

pub(super) fn upload_texture_mips(
    queue: &Queue,
    texture: &Texture,
    layer: u32,
    tex_size: u32,
    tex_mips: u32,
    rgba: &[u8],
) {
    static LUTS: std::sync::OnceLock<SrgbLuts> = std::sync::OnceLock::new();
    let luts = LUTS.get_or_init(SrgbLuts::new);
    let mut level_data = rgba.to_vec();
    let mut size = tex_size;
    for mip in 0..tex_mips {
        queue.write_texture(
            TexelCopyTextureInfo {
                texture,
                mip_level: mip,
                origin: Origin3d {
                    x: 0,
                    y: 0,
                    z: layer,
                },
                aspect: TextureAspect::All,
            },
            &level_data,
            TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(size * 4),
                rows_per_image: Some(size),
            },
            Extent3d {
                width: size,
                height: size,
                depth_or_array_layers: 1,
            },
        );
        if size > 1 {
            level_data = downsample_mip_srgb(&level_data, size, luts);
            size /= 2;
        }
    }
}

/// `sampled` depth feeds the occlusion pass. WebGL cannot read multisampled depth.
pub(super) fn make_depth(
    device: &Device,
    width: u32,
    height: u32,
    sample_count: u32,
    sampled: bool,
) -> TextureView {
    device
        .create_texture(&TextureDescriptor {
            label: Some("depth"),
            size: Extent3d {
                width: width.max(1),
                height: height.max(1),
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count,
            dimension: TextureDimension::D2,
            format: TextureFormat::Depth24Plus,
            usage: if sampled {
                TextureUsages::RENDER_ATTACHMENT | TextureUsages::TEXTURE_BINDING
            } else {
                TextureUsages::RENDER_ATTACHMENT
            },
            view_formats: &[],
        })
        .create_view(&Default::default())
}

pub(super) fn make_msaa_color(
    device: &Device,
    width: u32,
    height: u32,
    format: TextureFormat,
    sample_count: u32,
) -> TextureView {
    device
        .create_texture(&TextureDescriptor {
            label: Some("msaa_color"),
            size: Extent3d {
                width: width.max(1),
                height: height.max(1),
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count,
            dimension: TextureDimension::D2,
            format,
            usage: TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        })
        .create_view(&Default::default())
}

pub(super) fn make_wear_texture(device: &Device, width: u32, height: u32) -> (Texture, TextureView) {
    let tex = device.create_texture(&TextureDescriptor {
        label: Some("ground_wear"),
        size: Extent3d {
            width: width.max(1),
            height: height.max(1),
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: TextureDimension::D2,
        format: TextureFormat::R8Unorm,
        usage: TextureUsages::TEXTURE_BINDING | TextureUsages::COPY_DST,
        view_formats: &[],
    });
    let view = tex.create_view(&Default::default());
    (tex, view)
}

/// Stand-in for a map that arrives with the first island.
pub(super) fn blank_map(device: &Device, format: TextureFormat) -> TextureView {
    device
        .create_texture(&TextureDescriptor {
            label: Some("blank map"),
            size: Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format,
            usage: TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        })
        .create_view(&Default::default())
}

/// Painted materials and the shape of the island, shared by every scene shader.
pub(super) struct LiveMaps {
    pub materials: TextureView,
    pub coast: TextureView,
    pub lamps: TextureView,
}

#[allow(clippy::too_many_arguments)]
pub(super) fn make_live_bind_group(
    device: &Device,
    layout: &BindGroupLayout,
    live_frame: &Buffer,
    tex_view: &TextureView,
    tex_sampler: &Sampler,
    shadow_view: &TextureView,
    shadow_sampler: &Sampler,
    wear_view: &TextureView,
    wear_sampler: &Sampler,
    maps: &LiveMaps,
    waves: &TextureView,
) -> BindGroup {
    device.create_bind_group(&BindGroupDescriptor {
        label: Some("live_bind_group"),
        layout,
        entries: &[
            BindGroupEntry {
                binding: 0,
                resource: live_frame.as_entire_binding(),
            },
            BindGroupEntry {
                binding: 1,
                resource: BindingResource::TextureView(tex_view),
            },
            BindGroupEntry {
                binding: 2,
                resource: BindingResource::Sampler(tex_sampler),
            },
            BindGroupEntry {
                binding: 3,
                resource: BindingResource::TextureView(shadow_view),
            },
            BindGroupEntry {
                binding: 4,
                resource: BindingResource::Sampler(shadow_sampler),
            },
            BindGroupEntry {
                binding: 5,
                resource: BindingResource::TextureView(wear_view),
            },
            BindGroupEntry {
                binding: 6,
                resource: BindingResource::Sampler(wear_sampler),
            },
            BindGroupEntry {
                binding: 7,
                resource: BindingResource::TextureView(&maps.materials),
            },
            BindGroupEntry {
                binding: 8,
                resource: BindingResource::TextureView(&maps.coast),
            },
            BindGroupEntry {
                binding: 9,
                resource: BindingResource::TextureView(waves),
            },
            BindGroupEntry {
                binding: 10,
                resource: BindingResource::TextureView(&maps.lamps),
            },
        ],
    })
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn srgb_roundtrip_is_exact() {
        for v in 0u8..=255 {
            let lin = srgb_to_linear_u8(v);
            assert_eq!(linear_to_srgb_u8(lin), v);
        }
    }

    #[test]
    fn mip_downsample_preserves_solid_color_and_energy() {
        // 4x4 checkerboard of black (0) and white (255): linear average is 0.5 -> sRGB ~188
        let mut src = vec![0u8; 4 * 4 * 4];
        for y in 0..4 {
            for x in 0..4 {
                let o = (y * 4 + x) * 4;
                let v = if (x + y) % 2 == 0 { 255 } else { 0 };
                src[o] = v;
                src[o + 1] = v;
                src[o + 2] = v;
                src[o + 3] = 200;
            }
        }
        let luts = SrgbLuts::new();
        let dst = downsample_mip_srgb(&src, 4, &luts);
        assert_eq!(dst.len(), 2 * 2 * 4);
        // Linear 0.5 encodes to ~188 in sRGB (not naive 128).
        assert!((186..=190).contains(&dst[0]), "got {}", dst[0]);
        assert_eq!(dst[3], 200);
    }

}
