//! Explicit WebGPU resource lifetime guards.
//!
//! In wgpu's browser WebGPU backend, `WebDevice`, `WebBuffer`, and `WebTexture`
//! drops are no-ops that rely on JavaScript GC. Wrapping owned and shared GPU
//! handles here calls `.destroy()` deterministically on WebGPU when a resource
//! is replaced, removed, or torn down, while leaving WebGL (`wgpu_core`) drop
//! semantics untouched.

use std::ops::Deref;
use std::sync::Arc;
use wgpu::{Buffer, Device, Texture, TextureView};

pub(super) trait GpuResource {
    fn destroy_gpu(&self);
}

impl GpuResource for Buffer {
    fn destroy_gpu(&self) {
        self.destroy();
    }
}

impl GpuResource for Texture {
    fn destroy_gpu(&self) {
        self.destroy();
    }
}

impl GpuResource for TextureView {
    fn destroy_gpu(&self) {
        self.texture().destroy();
    }
}

impl GpuResource for Device {
    fn destroy_gpu(&self) {
        self.destroy();
    }
}

/// Exclusive GPU resource owner. Not `Clone`, so an unshared resource cannot be
/// aliased and destroyed early.
pub(super) struct Owned<T: GpuResource> {
    resource: T,
    explicit_destroy: bool,
}

impl<T: GpuResource> Owned<T> {
    pub(super) fn new(resource: T, explicit_destroy: bool) -> Self {
        Self {
            resource,
            explicit_destroy,
        }
    }
}

impl<T: GpuResource> Deref for Owned<T> {
    type Target = T;

    fn deref(&self) -> &Self::Target {
        &self.resource
    }
}

impl<T: GpuResource> Drop for Owned<T> {
    fn drop(&mut self) {
        if self.explicit_destroy {
            self.resource.destroy_gpu();
        }
    }
}

/// Refcounted GPU resource handle for geometry/instance buffers shared across
/// spatial cells. Calls `.destroy()` only when the last handle drops.
pub(super) struct Shared<T: GpuResource>(Arc<Owned<T>>);

impl<T: GpuResource> Shared<T> {
    pub(super) fn new(resource: T, explicit_destroy: bool) -> Self {
        Self(Arc::new(Owned::new(resource, explicit_destroy)))
    }
}

impl<T: GpuResource> Clone for Shared<T> {
    fn clone(&self) -> Self {
        Self(Arc::clone(&self.0))
    }
}

impl<T: GpuResource> Deref for Shared<T> {
    type Target = T;

    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::BTreeMap;
    use std::rc::Rc;

    struct FakeHandle {
        name: &'static str,
        log: Rc<RefCell<Vec<&'static str>>>,
    }

    impl FakeHandle {
        fn new(name: &'static str, log: &Rc<RefCell<Vec<&'static str>>>) -> Self {
            Self {
                name,
                log: Rc::clone(log),
            }
        }
    }

    impl GpuResource for FakeHandle {
        fn destroy_gpu(&self) {
            self.log.borrow_mut().push(self.name);
        }
    }

    #[test]
    fn owned_destroys_on_webgpu_replacement_and_removal_only() {
        let webgpu_log = Rc::new(RefCell::new(Vec::new()));
        let mut replay_depth = Some(Owned::new(
            FakeHandle::new("replay_depth", &webgpu_log),
            true,
        ));
        let mut msaa_color = Some(Owned::new(
            FakeHandle::new("msaa_color_1", &webgpu_log),
            true,
        ));
        let mut msaa_depth = Owned::new(FakeHandle::new("msaa_depth_1", &webgpu_log), true);
        assert_eq!(replay_depth.as_ref().unwrap().name, "replay_depth");
        assert_eq!(msaa_color.as_ref().unwrap().name, "msaa_color_1");
        assert_eq!(msaa_depth.name, "msaa_depth_1");

        // Simulate resize: clear replay depth and replace MSAA attachments.
        drop(replay_depth.take());
        drop(msaa_color.take());
        assert_eq!(*webgpu_log.borrow(), vec!["replay_depth", "msaa_color_1"]);
        msaa_color = Some(Owned::new(
            FakeHandle::new("msaa_color_2", &webgpu_log),
            true,
        ));
        msaa_depth = Owned::new(FakeHandle::new("msaa_depth_2", &webgpu_log), true);
        assert_eq!(
            *webgpu_log.borrow(),
            vec!["replay_depth", "msaa_color_1", "msaa_depth_1"]
        );

        let mut chunks = BTreeMap::new();
        chunks.insert(
            1,
            Owned::new(FakeHandle::new("chunk_1a", &webgpu_log), true),
        );
        chunks.insert(
            1,
            Owned::new(FakeHandle::new("chunk_1b", &webgpu_log), true),
        );
        chunks.remove(&1);
        assert_eq!(
            *webgpu_log.borrow(),
            vec![
                "replay_depth",
                "msaa_color_1",
                "msaa_depth_1",
                "chunk_1a",
                "chunk_1b"
            ]
        );

        drop((replay_depth, msaa_color, msaa_depth));
        assert_eq!(
            *webgpu_log.borrow(),
            vec![
                "replay_depth",
                "msaa_color_1",
                "msaa_depth_1",
                "chunk_1a",
                "chunk_1b",
                "msaa_color_2",
                "msaa_depth_2"
            ]
        );

        // WebGL mode must never call explicit destroy.
        let webgl_log = Rc::new(RefCell::new(Vec::new()));
        let mut gl_depth = Some(Owned::new(FakeHandle::new("gl_depth", &webgl_log), false));
        let mut gl_buf = Owned::new(FakeHandle::new("gl_buf_1", &webgl_log), false);
        assert_eq!(gl_depth.as_ref().unwrap().name, "gl_depth");
        assert_eq!(gl_buf.name, "gl_buf_1");
        drop(gl_depth.take());
        gl_buf = Owned::new(FakeHandle::new("gl_buf_2", &webgl_log), false);
        drop((gl_depth, gl_buf));
        assert!(webgl_log.borrow().is_empty());
    }

    #[test]
    fn shared_waits_for_last_handle_before_destroying() {
        let log = Rc::new(RefCell::new(Vec::new()));
        let mut cells = BTreeMap::new();
        {
            // Mirrors upload_tree_cells: create once, move out, clone across cells, drop temp.
            let temporary = Shared::new(FakeHandle::new("tree_vb", &log), true);
            cells.insert(10, temporary.clone());
            cells.insert(11, temporary.clone());
            cells.insert(12, temporary.clone());
        }
        assert!(log.borrow().is_empty());

        cells.remove(&10);
        assert!(log.borrow().is_empty());
        cells.remove(&11);
        assert!(log.borrow().is_empty());
        cells.remove(&12);
        assert_eq!(*log.borrow(), vec!["tree_vb"]);

        // WebGL shared buffers never trigger explicit destroy.
        let gl_log = Rc::new(RefCell::new(Vec::new()));
        let a = Shared::new(FakeHandle::new("gl_shared", &gl_log), false);
        let b = a.clone();
        drop(a);
        drop(b);
        assert!(gl_log.borrow().is_empty());
    }

    #[test]
    fn shared_replacement_with_shrinking_cell_group_releases_once_all_old_cells_go() {
        let log = Rc::new(RefCell::new(Vec::new()));
        let mut chunks = BTreeMap::new();

        let old_vb = Shared::new(FakeHandle::new("old_vb", &log), true);
        for key in 0..4 {
            chunks.insert(key, old_vb.clone());
        }
        drop(old_vb);

        // Replace keys 0..2 with a smaller 2-cell upload.
        let new_vb = Shared::new(FakeHandle::new("new_vb", &log), true);
        for key in 0..2 {
            chunks.insert(key, new_vb.clone());
        }
        drop(new_vb);
        assert!(
            log.borrow().is_empty(),
            "cells 2 and 3 still reference old_vb"
        );

        // Remove stale trailing keys one by one.
        chunks.remove(&2);
        assert!(log.borrow().is_empty(), "cell 3 still references old_vb");
        chunks.remove(&3);
        assert_eq!(*log.borrow(), vec!["old_vb"]);

        chunks.clear();
        assert_eq!(*log.borrow(), vec!["old_vb", "new_vb"]);
    }

    #[test]
    fn teardown_destroys_resources_before_device_on_webgpu_and_skips_on_webgl() {
        struct MockViewer {
            _attachment: Owned<FakeHandle>,
            _chunk: Shared<FakeHandle>,
            _teardown: Option<Owned<FakeHandle>>,
        }

        let gpu_log = Rc::new(RefCell::new(Vec::new()));
        let gpu_viewer = MockViewer {
            _attachment: Owned::new(FakeHandle::new("msaa_depth", &gpu_log), true),
            _chunk: Shared::new(FakeHandle::new("world_vb", &gpu_log), true),
            _teardown: Some(Owned::new(FakeHandle::new("device", &gpu_log), true)),
        };
        drop(gpu_viewer);
        assert_eq!(*gpu_log.borrow(), vec!["msaa_depth", "world_vb", "device"]);

        let gl_log = Rc::new(RefCell::new(Vec::new()));
        let gl_viewer = MockViewer {
            _attachment: Owned::new(FakeHandle::new("msaa_depth", &gl_log), false),
            _chunk: Shared::new(FakeHandle::new("world_vb", &gl_log), false),
            _teardown: None,
        };
        drop(gl_viewer);
        assert!(gl_log.borrow().is_empty());
    }

    #[test]
    fn replacing_bind_group_resource_destroys_old_after_rebind() {
        let log = Rc::new(RefCell::new(Vec::new()));
        let mut wear_texture = Owned::new(FakeHandle::new("wear_1", &log), true);

        let old = std::mem::replace(
            &mut wear_texture,
            Owned::new(FakeHandle::new("wear_2", &log), true),
        );
        log.borrow_mut().push("rebind_live_group");
        drop(old);

        assert_eq!(*log.borrow(), vec!["rebind_live_group", "wear_1"]);
        drop(wear_texture);
        assert_eq!(*log.borrow(), vec!["rebind_live_group", "wear_1", "wear_2"]);
    }
}
