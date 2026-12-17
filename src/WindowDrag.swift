import AppKit

/// WebKit fills the content view. Keep the drag in AppKit and use global
/// points (including negative coordinates on an external display).
final class PresentationWindow: NSWindow {
    var isStage = false
    var onStageDoubleClick: (() -> Void)?
    private var dragRects: [CGRect] = []
    private var controls: [CGRect] = []
    private var grab: NSPoint?
    private var startLocation: CGPoint?
    private var startOrigin=NSPoint.zero
    private var moving = false

    override func resignKey() {
        grab=nil
        super.resignKey()
    }

    func updateDragRegions(_ payload: [String: Any]) {
        func rects(_ key: String) -> [CGRect] {
            (payload[key] as? [[Double]] ?? []).prefix(24).compactMap {
                guard $0.count == 4, $0.allSatisfy({$0.isFinite}), $0[2]>0, $0[3]>0 else {return nil}
                return CGRect(x:$0[0],y:$0[1],width:$0[2],height:$0[3])
            }
        }
        dragRects=rects("regions")
        controls=rects("controls")
    }

    override func sendEvent(_ event: NSEvent) {
        if event.type == .leftMouseDown { grab=nil;moving=false }
        if let offset=grab {
            if event.type == .leftMouseUp { grab=nil;return }
            if event.type == .leftMouseDragged {
                guard !styleMask.contains(.fullScreen), isMovable else { grab=nil;return }
                // Use the event's absolute screen position. Queued local points
                // may have been measured before the preceding window move.
                let target:NSPoint
                if let start=startLocation, let position=event.cgEvent?.location {
                    target=NSPoint(x:startOrigin.x+position.x-start.x,y:startOrigin.y-position.y+start.y)
                } else {
                    let raw=convertPoint(toScreen:event.locationInWindow)
                    target=NSPoint(x:raw.x-offset.x,y:raw.y-offset.y)
                }
                let p=NSPoint(x:target.x+offset.x,y:target.y+offset.y)
                if !moving && hypot(target.x-frame.minX,target.y-frame.minY)<2 {return}
                moving=true
                let dest=NSRect(origin:target,size:frame.size)
                let display=NSScreen.screens.first(where:{$0.frame.contains(p)}) ?? screen
                setFrameOrigin(constrainFrameRect(dest,to:display).origin)
                return
            }
        }
        guard event.type == .leftMouseDown, isMovable, attachedSheet == nil,
              !styleMask.contains(.fullScreen), let content = contentView else {
            super.sendEvent(event);return
        }
        let point=content.convert(event.locationInWindow,from:nil)
        let p=CGPoint(x:point.x,y:content.isFlipped ? point.y : content.bounds.height-point.y)
        // Preserve the resize rim and the system traffic lights.
        guard content.bounds.insetBy(dx:5,dy:5).contains(point),
              !(p.x < 88 && p.y < 37),
              isStage || (dragRects.contains { $0.contains(p) } &&
                          !controls.contains { $0.insetBy(dx:-3,dy:-3).contains(p) }) else {
            super.sendEvent(event);return
        }
        if !isKeyWindow { makeKeyAndOrderFront(nil) }
        if event.clickCount == 2 {
            if isStage { onStageDoubleClick?() }
            else if p.y<66 { performZoom(nil) }
        } else {
            startOrigin=frame.origin
            startLocation=event.cgEvent?.location
            grab=event.locationInWindow
        }
    }
}
