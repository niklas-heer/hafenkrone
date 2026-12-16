use wgpu::{CurrentSurfaceTexture, SurfaceTexture};

/// A hidden or busy canvas has no frame to present. If the surface changed
/// during a resize, give the current device one chance to reconfigure it.
pub(super) fn acquire(
    mut next: impl FnMut() -> CurrentSurfaceTexture,
    configure: impl FnOnce(),
) -> Result<Option<SurfaceTexture>, &'static str> {
    use CurrentSurfaceTexture::*;
    let target = match next() {
        Outdated | Lost => {
            configure();
            next()
        }
        other => other,
    };
    match target {
        Success(frame) | Suboptimal(frame) => Ok(Some(frame)),
        Timeout | Occluded => Ok(None),
        Outdated | Lost => Err("surface unavailable after reconfiguration"),
        Validation => Err("surface validation failed"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use CurrentSurfaceTexture::*;

    #[test]
    fn background_and_timeout_skip_the_frame() {
        for status in [Timeout, Occluded] {
            let mut once = Some(status);
            assert!(acquire(|| once.take().unwrap(), || panic!())
                .unwrap()
                .is_none());
        }
    }

    #[test]
    fn changed_surface_retries_once_but_validation_does_not() {
        for status in [Lost, Outdated] {
            let mut sequence = [status, Occluded].into_iter();
            let mut configured = false;
            assert!(acquire(|| sequence.next().unwrap(), || configured = true)
                .unwrap()
                .is_none());
            assert!(configured);
        }
        assert!(acquire(|| Lost, || {}).is_err());
        assert!(acquire(|| Validation, || panic!()).is_err());
    }
}
